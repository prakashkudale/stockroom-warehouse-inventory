import { ChevronDown, Check } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

export type FilterOption={value:string;label:string;disabled?:boolean};
export function FilterSelect({label,value,options,onChange,disabled=false}:{label:string;value:string;options:FilterOption[];onChange:(value:string)=>void;disabled?:boolean}){
  const [open,setOpen]=useState(false),[active,setActive]=useState(0),[placement,setPlacement]=useState({top:0,left:0,width:180,maxHeight:320});
  const root=useRef<HTMLDivElement>(null),trigger=useRef<HTMLButtonElement>(null),menu=useRef<HTMLDivElement>(null),menuId=useId();
  const enabled=options.map((option,index)=>option.disabled?-1:index).filter(index=>index>=0);
  const selected=options.find(option=>option.value===value);
  function show(){const index=options.findIndex(option=>option.value===value&&!option.disabled);setActive(index>=0?index:enabled[0]??0);const bounds=trigger.current?.getBoundingClientRect();if(bounds){const width=Math.min(Math.max(bounds.width,180),window.innerWidth-24),left=Math.max(12,Math.min(bounds.left,window.innerWidth-width-12));const below=window.innerHeight-bounds.bottom-12,above=bounds.top-12,wanted=Math.min(320,options.length*42+12),placeAbove=below<wanted&&above>below,maxHeight=Math.max(80,Math.min(wanted,placeAbove?above:below)),top=placeAbove?Math.max(8,bounds.top-6-maxHeight):bounds.bottom+6;setPlacement({top,left,width,maxHeight});}setOpen(true);}
  function choose(index:number){const option=options[index];if(!option||option.disabled)return;onChange(option.value);setOpen(false);trigger.current?.focus({preventScroll:true});}
  useEffect(()=>{if(!open)return;const outside=(event:PointerEvent)=>{if(!root.current?.contains(event.target as Node)&&!menu.current?.contains(event.target as Node))setOpen(false);};document.addEventListener('pointerdown',outside);return()=>document.removeEventListener('pointerdown',outside);},[open]);
  useEffect(()=>{if(!open)return;const close=()=>setOpen(false);window.addEventListener('scroll',close);window.addEventListener('resize',close);return()=>{window.removeEventListener('scroll',close);window.removeEventListener('resize',close);};},[open]);
  useEffect(()=>{if(open)menu.current?.querySelectorAll<HTMLButtonElement>('[role="option"]')[active]?.focus({preventScroll:true});},[open,active]);
  function key(event:React.KeyboardEvent){if(event.key==='Escape'){event.preventDefault();setOpen(false);trigger.current?.focus();return;}if(event.key==='Tab'){setOpen(false);return;}if(!open){if(['ArrowDown','ArrowUp','Enter',' '].includes(event.key)){event.preventDefault();show();}return;}const current=enabled.indexOf(active);if(event.key==='ArrowDown'||event.key==='ArrowUp'){event.preventDefault();setActive(enabled[(current+(event.key==='ArrowDown'?1:-1)+enabled.length)%enabled.length]??active);}else if(event.key==='Home'){event.preventDefault();setActive(enabled[0]??active);}else if(event.key==='End'){event.preventDefault();setActive(enabled.at(-1)??active);}else if(event.key==='Enter'||event.key===' '){event.preventDefault();choose(active);}}
  return <div className={'filter-select'+(open?' is-open':'')} ref={root} onKeyDown={key}>
    <button ref={trigger} type="button" className="filter-select-trigger" aria-label={label} data-value={value} aria-haspopup="listbox" aria-expanded={open} aria-controls={open?menuId:undefined} disabled={disabled} onClick={()=>open?setOpen(false):show()}><span>{selected?.label??'Choose'}</span><ChevronDown size={15} aria-hidden="true"/></button>
    {open&&createPortal(<div ref={menu} className="filter-select-menu" id={menuId} role="listbox" aria-label={label} style={placement}>{options.map((option,index)=><button type="button" role="option" data-value={option.value} aria-selected={option.value===value} tabIndex={index===active?0:-1} disabled={option.disabled} key={option.value} onClick={()=>choose(index)}><span>{option.label}</span>{option.value===value&&<Check size={15} aria-hidden="true"/>}</button>)}</div>,root.current?.closest('dialog')??document.body)}
  </div>;
}
