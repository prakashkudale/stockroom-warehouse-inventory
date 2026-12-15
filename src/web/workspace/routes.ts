export const pagePaths = {
  warehouses: '/warehouses',
  products: '/products',
  stock: '/stock',
  categories: '/master/categories',
  suppliers: '/master/suppliers',
  units: '/master/units',
  team: '/team',
  purchaseOrders:'/purchase-orders',
  salesOrders:'/sales-orders',
  customers:'/master/customers',
} as const;
export type Page = keyof typeof pagePaths;
export type WorkspacePage = Page | 'not-found';
export function readPage(): WorkspacePage {
  const path=location.pathname.replace(/\/+$/,'')||'/';
  if(path==='/')return 'warehouses';
  return (Object.keys(pagePaths) as Page[]).find(page=>pagePaths[page]===path)??'not-found';
}
export function pageAddress(page:Page) {
  const url=new URL(location.href);
  url.pathname=pagePaths[page];
  url.searchParams.delete('organization');
  url.searchParams.delete('warehouse');
  url.searchParams.delete('page');
  return url;
}
