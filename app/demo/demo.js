// Runs the real booking rules against pretend payments, entirely in this page.
import { createBookings } from "/app/bookings.js";
const $ = id => document.getElementById(id), HOUR = 3600e3, rand = c => "R" + c / 100;
const ACTS = ["request", "confirm", "decline", "wait", "ride", "noride"];
let app, b, time;
const say = {
  requested: () => `The ${rand(b.total)} shows as a pending charge on the rider's card. The shuttle has 12 hours to answer.`,
  confirmed: () => `The seats are booked. The ${rand(b.total)} is held in escrow until the ride is done.`,
  declined: () => "The shuttle said no. The pending charge is released and the rider pays nothing.",
  expired: () => "Nobody answered in 12 hours. The pending charge is released and the rider pays nothing.",
  fulfilled: () => `The ride is done. The shuttle gets ${rand(b.payout)} and Shuttlr keeps ${rand(b.fee)}.`,
  refunded: () => `The ride didn't happen. The full ${rand(b.total)} goes back to the rider.`
};
const show = () => {
  const s = b ? b.status : "", money = b ? b.money : "";
  $("say").textContent = b ? say[s]() : "The rider hasn't paid yet.";
  $("cash").style.setProperty("--at", money === "escrow" ? 1 : money === "paid out" ? 2 : 0);
  $("cash").classList.toggle("pending", money === "pending");
  $("cash").textContent = money === "paid out" ? rand(b.payout) : "R700";
  $("s0").textContent = money === "pending" ? "Pending" : money === "returned" ? "Returned" : "";
  $("s1").textContent = money === "escrow" ? "Held" : ""; $("s2").textContent = money === "paid out" ? "Paid" : "";
  $("clock").textContent = s === "requested" ? "New request for 2 seats. 12 hours left to answer." : s === "confirmed" ? "2 seats confirmed." : "No requests waiting.";
  const can = { "": ["request"], requested: ["confirm", "decline", "wait"], confirmed: ["ride", "noride"] }[s] || [];
  ACTS.forEach(a => { $(a).disabled = !can.includes(a); });
};
const reset = () => {
  b = null; time = 0;
  const ok = async () => ({ hold: "demo" });
  app = createBookings({ now: () => time, payments: { hold: ok, capture: ok, release: ok, refund: ok, payout: ok },
    trips: new Map([["demo", { seats: 16, price: 35000, departs: 72 * HOUR, operator: "demo" }]]) });
  show();
};
const act = {
  request: async () => { b = await app.request({ tripId: "demo", rider: "demo", seats: 2 }); },
  confirm: () => app.confirm(b.id), decline: () => app.decline(b.id),
  wait: () => { time += 12 * HOUR; return app.tidy(); },
  ride: () => { time = 80 * HOUR; return app.fulfil(b.id); },
  noride: () => { time = 80 * HOUR; return app.refund(b.id); }
};
ACTS.forEach(a => $(a).addEventListener("click", async () => { await act[a](); show(); }));
$("again").addEventListener("click", reset);
reset();
