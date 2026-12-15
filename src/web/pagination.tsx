import { ChevronLeft, ChevronRight } from 'lucide-react';
import { FilterSelect } from './filter-select.tsx';
export function Pagination({page,pageSize,total,onPage,onPageSize}:{page:number;pageSize:number;total:number;onPage:(page:number)=>void;onPageSize:(size:number)=>void}){
 const pages=Math.max(1,Math.ceil(total/pageSize)),start=total?(page-1)*pageSize+1:0,end=Math.min(page*pageSize,total);
 return <nav className="pagination" aria-label="List pages"><span>{start}–{end} of {total}</span><div className="pagination-size"><span>Rows per page</span><FilterSelect label="Rows per page" value={String(pageSize)} onChange={v=>onPageSize(Number(v))} options={[25,50,100].map(v=>({value:String(v),label:String(v)}))}/></div><div><button className="icon-button" aria-label="Previous page" disabled={page<=1} onClick={()=>onPage(page-1)}><ChevronLeft size={16}/></button><span>Page {page} of {pages}</span><button className="icon-button" aria-label="Next page" disabled={page>=pages} onClick={()=>onPage(page+1)}><ChevronRight size={16}/></button></div></nav>;
}
