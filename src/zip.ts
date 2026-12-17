// ZIP Store (method 0): no image re-encoding or compression. CRC32 and UTF-8 filenames.
const table = Uint32Array.from({length:256},(_,n)=>{for(let i=0;i<8;i++)n=n&1?0xedb88320^(n>>>1):n>>>1;return n>>>0;});
async function crc32(blob:Blob){let crc=0xffffffff;const reader=blob.stream().getReader();for(;;){const {done,value}=await reader.read();if(done)break;for(const byte of value)crc=table[(crc^byte)&255]^(crc>>>8);}return (crc^0xffffffff)>>>0;}
export async function zipOriginals(files:{name:string;blob:Blob}[]):Promise<Blob>{
  const parts:BlobPart[]=[],central:BlobPart[]=[],used=new Set<string>();let offset=0,centralSize=0;
  for(const file of files){const original=file.name.replace(/[\\/\x00-\x1f\x7f]/g,'_').replace(/^\.+$/,'image');let name=original||'image',n=2;while(used.has(name.toLowerCase())){const dot=original.lastIndexOf('.');name=dot>0?original.slice(0,dot)+' ('+n+++')'+original.slice(dot):original+' ('+n+++')';}used.add(name.toLowerCase());
    const encoded=new TextEncoder().encode(name),size=file.blob.size,crc=await crc32(file.blob);
    const local=new Uint8Array(30+encoded.length),l=new DataView(local.buffer);l.setUint32(0,0x04034b50,true);l.setUint16(4,20,true);l.setUint16(6,0x800,true);l.setUint16(12,33,true);l.setUint32(14,crc,true);l.setUint32(18,size,true);l.setUint32(22,size,true);l.setUint16(26,encoded.length,true);local.set(encoded,30);
    const c=new Uint8Array(46+encoded.length),v=new DataView(c.buffer);v.setUint32(0,0x02014b50,true);v.setUint16(4,20,true);v.setUint16(6,20,true);v.setUint16(8,0x800,true);v.setUint16(14,33,true);v.setUint32(16,crc,true);v.setUint32(20,size,true);v.setUint32(24,size,true);v.setUint16(28,encoded.length,true);v.setUint32(42,offset,true);c.set(encoded,46);
    parts.push(local,file.blob);central.push(c);offset+=local.length+size;centralSize+=c.length;
  }
  const end=new Uint8Array(22),e=new DataView(end.buffer);e.setUint32(0,0x06054b50,true);e.setUint16(8,files.length,true);e.setUint16(10,files.length,true);e.setUint32(12,centralSize,true);e.setUint32(16,offset,true);
  return new Blob([...parts,...central,end],{type:'application/zip'});
}
