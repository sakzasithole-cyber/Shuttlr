// The booking and payment rules. No payment company is connected yet: whichever one is
// chosen gets plugged in as `payments`. All amounts are in cents.
//
//   request   the rider's card is charged as a pending hold, seats are set aside
//   confirm   within 12 hours: the money moves into escrow
//   decline, or 12 hours with no answer: the pending charge is released
//   fulfil    after the ride: escrow pays the shuttle, less Shuttlr's commission
//   refund    the ride didn't happen: escrow goes back to the rider
export const CONFIRM_MS = 12 * 3600e3;
export const COMMISSION = 0.10;
const HOLDS_SEATS = ["requested", "confirmed", "fulfilled"];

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
      if (b.owed === "release") { await payments.release({ id: b.id, hold: b.hold }); b.money = "returned"; }
      if (b.owed === "refund") { await payments.refund({ id: b.id, hold: b.hold, amount: b.total }); b.money = "returned"; }
      if (b.owed === "payout") { await payments.payout({ id: b.id, to: trips.get(b.tripId).operator, amount: b.payout }); b.money = "paid out"; }
      b.owed = null;
    } catch (err) { b.lastError = String(err.message || err); }
    return b;
  };
  const close = (b, status, owed) => { b.status = status; b.owed = owed; return settle(b); };
  const mustBe = (b, status) => { if (b.status !== status) refuse(`This booking is already ${b.status}.`); };

  const request = ({ tripId, rider, seats }) => oneAtATime(async () => {
    const trip = trips.get(tripId) || refuse("We can't find that shuttle.");
    if (!Number.isInteger(seats) || seats < 1) refuse("Choose at least one seat.");
    if (now() >= trip.departs) refuse("That shuttle has already left.");
    if (seats > seatsLeft(tripId)) refuse("There aren't enough seats left.");
    const total = trip.price * seats, fee = Math.round(total * COMMISSION);
    const id = crypto.randomUUID();
    const { hold } = await payments.hold({ id, amount: total }); // throws if the card is refused: nothing is booked
    const at = now();
    const b = { id, tripId, rider, seats, total, fee, payout: total - fee, hold, status: "requested", money: "pending",
      // A shuttle can't confirm after it has left
      requestedAt: at, confirmBy: Math.min(at + CONFIRM_MS, trip.departs), owed: null };
    bookings.set(id, b);
    return b;
  });

  const confirm = id => oneAtATime(async () => {
    const b = find(id); mustBe(b, "requested");
    if (now() >= b.confirmBy) { await close(b, "expired", "release"); refuse("The time to confirm has passed, so the rider's money was released."); }
    await payments.capture({ id, hold: b.hold, amount: b.total }); // if this fails the booking stays unconfirmed
    b.status = "confirmed"; b.money = "escrow";
    return b;
  });

  const decline = id => oneAtATime(async () => { const b = find(id); mustBe(b, "requested"); return close(b, "declined", "release"); });

  const fulfil = id => oneAtATime(async () => {
    const b = find(id); mustBe(b, "confirmed");
    if (now() < trips.get(b.tripId).departs) refuse("The ride hasn't happened yet.");
    return close(b, "fulfilled", "payout");
  });

  const refund = id => oneAtATime(async () => { const b = find(id); mustBe(b, "confirmed"); return close(b, "refunded", "refund"); });

  // Run every few minutes: ends unanswered requests and retries money that is still owed
  const tidy = () => oneAtATime(async () => {
    for (const b of bookings.values()) {
      if (b.status === "requested" && now() >= b.confirmBy) await close(b, "expired", "release");
      else if (b.owed) await settle(b);
    }
  });

  return { request, confirm, decline, fulfil, refund, tidy, seatsLeft, get: find };
}
