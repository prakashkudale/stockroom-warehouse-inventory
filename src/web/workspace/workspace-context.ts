import type { Session } from '../../shared/types.ts';
type Context={userId:string;organizationId:string;warehouseId:string};
function stored(key:string) {
  try{return sessionStorage.getItem(key)??'';}catch{return '';}
}
export function historyContext():Context|undefined {
  const value=history.state?.stockroom;
  return value&&typeof value.userId==='string'&&typeof value.organizationId==='string'&&typeof value.warehouseId==='string'?value:undefined;
}
export function rememberedWarehouse(userId:string,organizationId:string) {
  const current=historyContext();
  return current?.userId===userId&&current.organizationId===organizationId?current.warehouseId:stored('stockroom.warehouse.'+userId+'.'+organizationId);
}
export function readWorkspaceContext(session:Session,preferred?:string):Context {
  const current=historyContext(),legacy=new URLSearchParams(location.search);
  const requested=preferred??legacy.get('organization')??(current?.userId===session.user.id?current.organizationId:stored('stockroom.business.'+session.user.id));
  const organization=session.organizations.find(o=>o.id===requested)??session.organizations[0];
  const organizationId=organization?.id??'';
  const warehouseId=legacy.get('organization')===organizationId?(legacy.get('warehouse')??''):rememberedWarehouse(session.user.id,organizationId);
  return {userId:session.user.id,organizationId,warehouseId};
}
export function saveWorkspaceContext(context:Context,url:URL,mode:'push'|'replace'='replace') {
  url.searchParams.delete('organization');url.searchParams.delete('warehouse');url.searchParams.delete('page');
  try {
    sessionStorage.setItem('stockroom.business.'+context.userId,context.organizationId);
    sessionStorage.setItem('stockroom.warehouse.'+context.userId+'.'+context.organizationId,context.warehouseId);
  }catch{/* Keep navigation working when browser storage is unavailable. */}
  const state={...history.state,stockroom:context};
  if(mode==='push')history.pushState(state,'',url);
  else history.replaceState(state,'',url);
}
