// Runs the real booking rules against pretend payments, entirely in this page.
import { createBookings } from "/app/bookings.js";
const $ = id => document.getElementById(id), HOUR = 3600e3, rand = c => "R" + (c % 100 ? (c / 100).toFixed(2) : c / 100);
const ACTS = ["request", "early", "late", "confirm", "decline", "wait", "ride", "complain", "back", "pay"];
let app, b, time;
const say = {
  requested: () => `The ${rand(b.total)} shows as a pending charge on the rider's card. The shuttle has 12 hours to answer.`,
  confirmed: () => `The seats are booked. The ${rand(b.total)} is held in escrow until 12 hours after the ride.`,
  declined: () => "The shuttle said no. The pending charge is released and the rider pays nothing.",
  expired: () => "Nobody answered in 12 hours. The pending charge is released and the rider pays nothing.",
  disputed: () => `The rider complained within 12 hours of the ride. The ${rand(b.total)} stays in escrow until Shuttlr decides.`,
  cancelled: () => b.penalty ? `The rider cancelled less than 24 hours before. They get ${rand(b.total - b.penalty)} back. The shuttle gets ${rand(b.payout)} and Shuttlr keeps ${rand(b.fee)}.`
    : `The rider cancelled in time. They get the full ${rand(b.total)} back.`,
  fulfilled: () => `The shuttle gets ${rand(b.payout)} and Shuttlr keeps ${rand(b.fee)}.`,
  refunded: () => `Shuttlr agreed with the rider. The full ${rand(b.total)} goes back to them.`
};
const show = () => {
  const s = b ? b.status : "", money = b ? b.money : "", out = money === "paid out" || money === "split";
  $("say").textContent = b ? say[s]() : "The rider hasn't paid yet.";
  $("cash").style.setProperty("--at", money === "escrow" ? 1 : out ? 2 : 0);
  $("cash").classList.toggle("pending", money === "pending");
  $("cash").textContent = out ? rand(b.payout) : "R700";
  $("s0").textContent = money === "pending" ? "Pending" : money === "returned" ? "Returned" : money === "split" ? rand(b.total - b.penalty) + " back" : "";
  $("s1").textContent = money === "escrow" ? "Held" : ""; $("s2").textContent = out ? "Paid" : "";
  $("clock").textContent = s === "requested" ? "New request for 2 seats. 12 hours left to answer." : s === "confirmed" ? "2 seats confirmed." : "No requests waiting.";
  const can = { "": ["request"], requested: ["confirm", "decline", "wait", "early"], confirmed: ["early", "late", "ride", "complain"], disputed: ["back", "pay"] }[s] || [];
  ACTS.forEach(a => { $(a).disabled = !can.includes(a); });
};
const reset = () => {
  b = null; time = 0;
  const ok = async () => ({ hold: "demo" });
  app = createBookings({ now: () => time, payments: { hold: ok, capture: ok, release: ok, refund: ok, payout: ok },
    trips: new Map([["demo", { seats: 16, price: 35000, departs: 72 * HOUR, ends: 84 * HOUR, operator: "demo" }]]) });
  show();
};
const act = {
  request: async () => { b = await app.request({ tripId: "demo", rider: "demo", seats: 2 }); },
  confirm: () => app.confirm(b.id), decline: () => app.decline(b.id),
  wait: () => { time += 12 * HOUR; return app.tidy(); },
  early: () => app.cancel(b.id),
  late: () => { time = 60 * HOUR; return app.cancel(b.id); },
  ride: () => { time = 96 * HOUR; return app.tidy(); },
  complain: () => { time = 86 * HOUR; return app.complain(b.id); },
  back: () => app.refund(b.id), pay: () => app.payShuttle(b.id)
};
ACTS.forEach(a => $(a).addEventListener("click", async () => { await act[a](); show(); }));
$("again").addEventListener("click", reset);
reset();
