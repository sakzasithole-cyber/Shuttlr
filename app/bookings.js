// The booking and payment rules. No payment company is connected yet: whichever one is
// chosen gets plugged in as `payments`. All amounts are in cents.
//
//   request   the rider's card is charged as a pending hold, seats are set aside
//   confirm   within 12 hours: the money moves into escrow
//   decline, or 12 hours with no answer: the pending charge is released
//   cancel    before the shuttle confirms, or 24 hours or more before it leaves: the rider
//             gets everything back. Later than that, the rider pays half.
//   complain  up to 12 hours after the ride ends: escrow is held until Shuttlr settles it
//   12 hours after the ride ends with no complaint: escrow pays the shuttle, less commission
//   refund    the ride didn't happen, or a complaint was upheld: escrow goes back to the rider
export const CONFIRM_MS = 12 * 3600e3;
export const COMPLAIN_MS = 12 * 3600e3;
export const FREE_CANCEL_MS = 24 * 3600e3;
export const LATE_PENALTY = 0.50;
export const COMMISSION = 0.10;
export const PENALTY_COMMISSION = 0.03;
const HOLDS_SEATS = ["requested", "confirmed", "disputed", "fulfilled"];

export class BookingError extends Error {}
const refuse = msg => { throw new BookingError(msg); };

export function createBookings({ trips, payments, now = Date.now, bookings = new Map() }) {
  // One change at a time, so two people can't get the last seat and an answer can't
  // cross with the 12-hour limit. A database needs to give the same guarantee.
  let queue = Promise.resolve();
  const oneAtATime = fn => { const run = queue.then(fn); queue = run.catch(() => {}); return run; };
  const find = id => bookings.get(id) || refuse("We can't find that booking.");
  const seatsLeft = tripId => trips.get(tripId).seats -
    [...bookings.values()].filter(b => b.tripId === tripId && HOLDS_SEATS.includes(b.status)).reduce((n, b) => n + b.seats, 0);

  // Money going back or out must not be lost if the payment company is down: it stays
  // marked as owed, and tidy() tries again. The booking id lets them ignore repeats.
  const settle = async b => {
    try {
      while (b.owed.length) {
        const { kind, amount } = b.owed[0];
        if (kind === "release") await payments.release({ id: b.id, hold: b.hold });
        if (kind === "refund") await payments.refund({ id: b.id, hold: b.hold, amount });
        if (kind === "payout") await payments.payout({ id: b.id, to: trips.get(b.tripId).operator, amount });
        b.owed.shift();
      }
      b.money = b.settled;
    } catch (err) { b.lastError = String(err.message || err); }
    return b;
  };
  const close = (b, status, settled, ...owed) => { b.status = status; b.settled = settled; b.owed = owed; return settle(b); };
  const release = (b, status) => close(b, status, "returned", { kind: "release", amount: b.total });
  const refundAll = (b, status) => close(b, status, "returned", { kind: "refund", amount: b.total });
  const pay = b => close(b, "fulfilled", "paid out", { kind: "payout", amount: b.payout });
  const complainBy = b => trips.get(b.tripId).ends + COMPLAIN_MS;
  const mustBe = (b, status) => { if (b.status !== status) refuse(`This booking is already ${b.status}.`); };

  const request = ({ tripId, rider, seats }) => oneAtATime(async () => {
    const trip = trips.get(tripId) || refuse("We can't find that shuttle.");
    if (!Number.isInteger(seats) || seats < 1) refuse("Choose at least one seat.");
    if (!(trip.ends > trip.departs)) refuse("That shuttle needs a finish time first.");
    if (now() >= trip.departs) refuse("That shuttle has already left.");
    if (seats > seatsLeft(tripId)) refuse("There aren't enough seats left.");
    const total = trip.price * seats, fee = Math.round(total * COMMISSION);
    const id = crypto.randomUUID();
    const { hold } = await payments.hold({ id, amount: total }); // throws if the card is refused: nothing is booked
    const at = now();
    const b = { id, tripId, rider, seats, total, fee, payout: total - fee, hold, status: "requested", money: "pending",
      // A shuttle can't confirm after it has left
      requestedAt: at, confirmBy: Math.min(at + CONFIRM_MS, trip.departs), owed: [] };
    bookings.set(id, b);
    return b;
  });

  const confirm = id => oneAtATime(async () => {
    const b = find(id); mustBe(b, "requested");
    if (now() >= b.confirmBy) { await release(b, "expired"); refuse("The time to confirm has passed, so the rider's money was released."); }
    await payments.capture({ id, hold: b.hold, amount: b.total }); // if this fails the booking stays unconfirmed
    b.status = "confirmed"; b.money = "escrow";
    return b;
  });

  const decline = id => oneAtATime(async () => { const b = find(id); mustBe(b, "requested"); return release(b, "declined"); });

  const cancel = id => oneAtATime(async () => {
    const b = find(id), { departs } = trips.get(b.tripId);
    if (b.status === "requested") return release(b, "cancelled");
    mustBe(b, "confirmed");
    if (now() >= departs) refuse("The shuttle has already left. If something went wrong, tell us instead.");
    if (departs - now() >= FREE_CANCEL_MS) return refundAll(b, "cancelled");
    // The kept half goes to the shuttle, which lost the seat, less 3% for Shuttlr
    b.penalty = Math.round(b.total * LATE_PENALTY);
    b.fee = Math.round(b.penalty * PENALTY_COMMISSION); b.payout = b.penalty - b.fee;
    return close(b, "cancelled", "split", { kind: "refund", amount: b.total - b.penalty }, { kind: "payout", amount: b.payout });
  });

  const complain = (id, reason = "") => oneAtATime(async () => {
    const b = find(id); mustBe(b, "confirmed");
    if (now() < trips.get(b.tripId).departs) refuse("The ride hasn't happened yet. You can still cancel.");
    if (now() >= complainBy(b)) { await pay(b); refuse("The 12 hours to complain have passed."); }
    b.status = "disputed"; b.reason = reason;
    return b;
  });

  // Shuttlr decides a complaint
  const payShuttle = id => oneAtATime(async () => { const b = find(id); mustBe(b, "disputed"); return pay(b); });
  const refund = id => oneAtATime(async () => {
    const b = find(id); if (b.status !== "disputed") mustBe(b, "confirmed");
    return refundAll(b, "refunded");
  });

  // Run every few minutes: ends unanswered requests, pays for finished rides and retries money still owed
  const tidy = () => oneAtATime(async () => {
    for (const b of bookings.values()) {
      if (b.status === "requested" && now() >= b.confirmBy) await release(b, "expired");
      else if (b.status === "confirmed" && now() >= complainBy(b)) await pay(b);
      else if (b.owed.length) await settle(b);
    }
  });

  return { request, confirm, decline, cancel, complain, payShuttle, refund, tidy, seatsLeft, get: find };
}
