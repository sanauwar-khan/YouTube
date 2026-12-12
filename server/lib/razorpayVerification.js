import crypto from "node:crypto";

export function verifyRazorpaySignature(orderId, paymentId, signature, secret) {
  if (
    typeof orderId !== "string" ||
    typeof paymentId !== "string" ||
    typeof signature !== "string" ||
    !/^[a-f\d]{64}$/i.test(signature) ||
    typeof secret !== "string" ||
    !secret
  ) {
    return false;
  }
  const expected = crypto.createHmac("sha256", secret).update(`${orderId}|${paymentId}`).digest();
  const provided = Buffer.from(signature, "hex");
  return provided.length === expected.length && crypto.timingSafeEqual(expected, provided);
}

export function isCapturedRazorpayPayment(payment, expected) {
  return Boolean(
    payment &&
    payment.id === expected.paymentId &&
    payment.order_id === expected.orderId &&
    payment.status === "captured" &&
    payment.amount === expected.amountPaise &&
    payment.currency === expected.currency
  );
}
