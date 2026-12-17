import React, { useEffect, useState } from 'react';
import { Icon } from './icon';
import { bytes, thumbnail, type FileItem, type TransferProgress } from './files';
export function FileProgress({progress}:{progress:TransferProgress}){
  const percent=progress.total?Math.round(progress.done/progress.total*100):0;
  return <div className="file-progress" role="status"><div><span>{progress.label}</span><strong>{percent}%</strong></div><progress max={progress.total||1} value={progress.done}/></div>;
}
function FileThumb({file}:{file:File|FileItem}){
  const [preview,setPreview]=useState<string|undefined>();
  useEffect(()=>{let active=true;setPreview(undefined);if(!('id' in file))void thumbnail(file).then(value=>{if(active)setPreview(value)});return()=>{active=false;};},[file]);
  const src='id' in file?file.thumbnail:preview;
  return <div className="file-thumb">{src?<img src={src} alt=""/>:<Icon name="image"/>}</div>;
}
export function FileRows({files,action,busy=false}:{files:readonly (File|FileItem)[];action:(index:number)=>void;busy?:boolean}){
  return <div className="file-rows">{files.map((file,i)=>{
    const original='id' in file;
    return <div className="file-row" key={original?file.id:i}><FileThumb file={file}/><div className="file-info"><span title={file.name}>{file.name}</span><small>{bytes(file.size)} · {file.name.split('.').pop()?.toUpperCase()||'Image'}</small></div><button type="button" className="icon-btn file-action" title={original?'Download original':'Remove image'} aria-label={(original?'Download ':'Remove ')+file.name} disabled={busy} onClick={()=>action(i)}><Icon name={original?'download':'x'}/></button></div>;
  })}</div>;
}
