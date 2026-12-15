export const maxQuantityMilli = 999999999999;
export function parseQuantity(value: string): number | undefined {
  if (!/^\d+(\.\d{1,3})?$/.test(value.trim())) return undefined;
  const [whole,fraction='']=value.trim().split('.');
  const result=Number(whole)*1000+Number(fraction.padEnd(3,'0'));
  return Number.isSafeInteger(result)&&result<=maxQuantityMilli?result:undefined;
}
export function formatQuantity(value: number) {
  return (value/1000).toLocaleString('en-US',{maximumFractionDigits:3});
}
