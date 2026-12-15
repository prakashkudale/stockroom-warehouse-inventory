export const maxPriceCents=99999999999;
export function lineTotal(quantityMilli:number,priceCents:number) {
  return Number((BigInt(quantityMilli)*BigInt(priceCents)+500n)/1000n);
}
export function formatMoney(cents:number) {
  return (cents/100).toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2});
}
