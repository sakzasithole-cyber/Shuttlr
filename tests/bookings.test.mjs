// The payment rules. Run: node --test tests/bookings.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { createBookings, BookingError } from "../app/bookings.js";
const HOUR = 3600e3;
const setup = (trip = {}) => {
  let time = 0; const calls = [], down = new Set();
  const op = name => async x => { if (down.has(name)) throw new Error(name + " is down"); calls.push([name, x.amount]); return { hold: "h" }; };
  const payments = Object.fromEntries(["hold", "capture", "release", "refund", "payout"].map(n => [n, op(n)]));
  const trips = new Map([["t", { seats: 4, price: 25000, departs: 100 * HOUR, ends: 110 * HOUR, operator: "op", ...trip }]]);
  const b = createBookings({ trips, payments, now: () => time, isVerified: async r => r !== "new" });
  return { b, calls, down, pass: h => { time += h * HOUR; }, ask: (seats = 2) => b.request({ tripId: "t", rider: "r", seats }) };
};
const refused = p => assert.rejects(p, BookingError);

test("confirmed in time: escrow until the ride, then the shuttle gets 90%", async () => {
  const s = setup(), x = await s.ask();
  assert.deepEqual([x.status, x.money], ["requested", "pending"]);
  s.pass(11.99); await s.b.confirm(x.id); assert.equal(x.money, "escrow");
  s.pass(109.99); await s.b.tidy(); assert.equal(x.money, "escrow"); // 121.98: a moment before 12 hours after the end
  s.pass(.02); await s.b.tidy(); await s.b.tidy(); assert.deepEqual([x.status, x.money], ["fulfilled", "paid out"]);
  assert.deepEqual(s.calls, [["hold", 50000], ["capture", 50000], ["payout", 45000]]);
  await refused(s.b.complain(x.id)); await refused(s.b.cancel(x.id)); await refused(s.b.refund(x.id)); assert.equal(s.calls.length, 3);
});
test("declined: the pending charge is released and never taken", async () => {
  const s = setup(), x = await s.ask(4); assert.equal(s.b.seatsLeft("t"), 0);
  await s.b.decline(x.id); assert.equal(x.money, "returned"); assert.equal(s.b.seatsLeft("t"), 4);
  await refused(s.b.confirm(x.id)); assert.deepEqual(s.calls.map(c => c[0]), ["hold", "release"]);
});
test("no answer in 12 hours: released, by the clean-up or by a late confirm", async () => {
  const s = setup(), x = await s.ask(1), y = await s.ask(1);
  s.pass(11.9); await s.b.tidy(); assert.equal(x.status, "requested");
  s.pass(.1); await refused(s.b.confirm(x.id)); await s.b.tidy();
  for (const z of [x, y]) assert.deepEqual([z.status, z.money], ["expired", "returned"]);
  assert.ok(!s.calls.some(c => c[0] === "capture"));
});
test("a shuttle leaving sooner than 12 hours must confirm before it leaves", async () => {
  const s = setup({ departs: 5 * HOUR, ends: 6 * HOUR }), x = await s.ask(); s.pass(5);
  await refused(s.b.confirm(x.id)); assert.equal(x.money, "returned"); await refused(s.ask());
});
test("two people can't get the last seats", async () => {
  const s = setup(), r = await Promise.allSettled([s.ask(3), s.ask(3)]);
  assert.deepEqual(r.map(x => x.status), ["fulfilled", "rejected"]); assert.equal(s.calls.length, 1);
  for (const n of [0, -1, 1.5, "2"]) await refused(s.ask(n));
});
test("a refused card books nothing, and a failed capture leaves it unconfirmed", async () => {
  const s = setup(); s.down.add("hold"); await assert.rejects(s.ask()); assert.equal(s.b.seatsLeft("t"), 4);
  s.down.clear(); const x = await s.ask(); s.down.add("capture"); await assert.rejects(s.b.confirm(x.id));
  assert.deepEqual([x.status, x.money], ["requested", "pending"]);
});
test("money still owed is retried once the payment company is back, and sent once", async () => {
  const s = setup(), x = await s.ask(); s.down.add("release"); await s.b.decline(x.id);
  assert.deepEqual([x.status, x.money, x.owed[0].kind], ["declined", "pending", "release"]);
  s.down.clear(); await s.b.tidy(); await s.b.tidy();
  assert.equal(x.money, "returned"); assert.equal(s.calls.filter(c => c[0] === "release").length, 1);
});
test("a ride that didn't happen is refunded in full", async () => {
  const s = setup(), x = await s.ask(); await s.b.confirm(x.id); await s.b.refund(x.id);
  assert.deepEqual(s.calls.at(-1), ["refund", 50000]); assert.equal(x.money, "returned");
});
test("cancelling: free before the shuttle confirms or 24 hours ahead, half after that", async () => {
  const s = setup(), early = await s.ask(1), soon = await s.ask(1), late = await s.ask(1);
  await s.b.confirm(soon.id); await s.b.confirm(late.id);
  await s.b.cancel(early.id); assert.equal(s.calls.at(-1)[0], "release"); assert.equal(early.money, "returned");
  s.pass(76); await s.b.cancel(soon.id); assert.deepEqual(s.calls.at(-1), ["refund", 25000]); // exactly 24 hours
  s.pass(.01); await s.b.cancel(late.id); assert.deepEqual(s.calls.slice(-2), [["refund", 12500], ["payout", 12125]]);
  assert.deepEqual([late.status, late.money, late.fee], ["cancelled", "split", 375]); assert.equal(s.b.seatsLeft("t"), 4);
  await refused(s.b.cancel(late.id));
  const left = await s.ask(1); await s.b.confirm(left.id); s.pass(24); await refused(s.b.cancel(left.id)); assert.equal(left.money, "escrow");
});
test("a late cancellation whose payout fails doesn't refund the rider twice", async () => {
  const s = setup(), x = await s.ask(); await s.b.confirm(x.id); s.pass(90); s.down.add("payout"); await s.b.cancel(x.id);
  assert.equal(x.money, "escrow"); s.down.clear(); await s.b.tidy(); assert.equal(x.money, "split");
  assert.deepEqual(s.calls.slice(2), [["refund", 25000], ["payout", 24250]]);
});
test("a complaint keeps the money in escrow until Shuttlr decides", async () => {
  const s = setup(), x = await s.ask(2), y = await s.ask(2); await s.b.confirm(x.id); await s.b.confirm(y.id);
  await refused(s.b.complain(x.id)); s.pass(121.9); await s.b.complain(x.id, "Late"); await s.b.complain(y.id);
  s.pass(500); await s.b.tidy(); assert.equal(x.money, "escrow"); assert.equal(s.calls.length, 4);
  await s.b.refund(x.id); await s.b.payShuttle(y.id); assert.deepEqual(s.calls.slice(4), [["refund", 50000], ["payout", 45000]]);
});
test("a complaint after 12 hours is too late, and the shuttle is paid once", async () => {
  const s = setup(), x = await s.ask(); await s.b.confirm(x.id); s.pass(122); await refused(s.b.complain(x.id)); await s.b.tidy();
  assert.deepEqual([x.money, s.calls.filter(c => c[0] === "payout").length], ["paid out", 1]);
});
test("a driver or vehicle can only be swapped for an approved one, and riders are told", async () => {
  const told = []; let time = 0, down = false;
  const ok = { approved: true, expires: 500 * HOUR }, pay = async () => ({ hold: "h" });
  const trip = { seats: 10, price: 25000, departs: 100 * HOUR, ends: 110 * HOUR, operator: "op", driver: "d1", vehicle: "v1" };
  const fleet = new Map([["op", { drivers: new Map([["d1", ok], ["d2", ok], ["unchecked", { ...ok, approved: false }], ["lapsing", { ...ok, expires: 105 * HOUR }]]),
    vehicles: new Map([["v1", { ...ok, seats: 10 }], ["v2", { ...ok, seats: 6 }], ["tiny", { ...ok, seats: 3 }]]) }], ["other", { drivers: new Map([["d9", ok]]), vehicles: new Map() }]]);
  const b = createBookings({ trips: new Map([["t", trip]]), fleet, now: () => time, isVerified: () => true, notify: async x => { if (down) throw new Error("down"); told.push(x); },
    payments: { hold: pay, capture: pay, release: pay, refund: pay, payout: pay } });
  const ask = rider => b.request({ tripId: "t", rider, seats: 2 }), swap = x => b.swap({ tripId: "t", operator: "op", ...x });
  const thandi = await ask("Thandi"); await ask("Sam"); const gone = await ask("Gone"); await b.confirm(thandi.id); await b.cancel(gone.id);
  for (const x of [{ driver: "unchecked" }, { driver: "lapsing" }, { driver: "stranger" }, { driver: "d9" }, { vehicle: "tiny" }, { vehicle: "nope" }, {}, { driver: "d1" }, { operator: "other", driver: "d9" }]) await refused(swap(x));
  assert.deepEqual([trip.driver, trip.vehicle, told.length], ["d1", "v1", 0]);
  await swap({ driver: "d2", vehicle: "v2" });
  assert.deepEqual(told.map(x => [x.rider, x.driver, x.vehicle]), [["Thandi", "d2", "v2"], ["Sam", "d2", "v2"]]);
  assert.equal(b.seatsLeft("t"), 2); // the new vehicle is smaller
  down = true; await swap({ driver: "d1" }); assert.equal(told.length, 2);
  down = false; await b.tidy(); await b.tidy(); assert.deepEqual(told.slice(2).map(x => x.driver), ["d1", "d1"]);
  time = 100 * HOUR; await refused(swap({ driver: "d2" }));
});
test("a rider who isn't verified can't book, and their card isn't touched", async () => {
  const s = setup(); await refused(s.b.request({ tripId: "t", rider: "new", seats: 1 })); assert.equal(s.calls.length, 0); assert.equal(s.b.seatsLeft("t"), 4);
  const plain = createBookings({ trips: new Map([["t", { seats: 1, price: 1, departs: 9e15, ends: 9.1e15 }]]), payments: {} }); await refused(plain.request({ tripId: "t", rider: "r", seats: 1 }));
});
