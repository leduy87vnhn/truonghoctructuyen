import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { Copy, Download, QrCode, Share2 } from 'lucide-react';
import { Modal, useToast } from '../ui.jsx';

export default function ClassJoinQr({ className, joinCode }) {
  const [open, setOpen] = useState(false),[src,setSrc]=useState('');
  const toast=useToast();
  const url=`${window.location.origin}/join-class/${encodeURIComponent(joinCode)}`;
  useEffect(()=>{if(open)QRCode.toDataURL(url,{width:360,margin:2,errorCorrectionLevel:'M'}).then(setSrc);},[open,url]);
  const copy=async()=>{await navigator.clipboard?.writeText(url);toast.success('Đã sao chép liên kết tham gia lớp');};
  const share=async()=>{if(navigator.share)await navigator.share({title:`Tham gia lớp ${className}`,text:`Mã lớp: ${joinCode}`,url});else copy();};
  const download=async()=>{const qr=await QRCode.toDataURL(url,{width:720,margin:3,errorCorrectionLevel:'H'});const image=new Image();image.onload=()=>{const c=document.createElement('canvas');c.width=900;c.height=1080;const x=c.getContext('2d');x.fillStyle='#fff';x.fillRect(0,0,c.width,c.height);x.fillStyle='#111827';x.textAlign='center';x.font='bold 38px sans-serif';x.fillText('THAM GIA LỚP HỌC',450,70);x.font='bold 32px sans-serif';x.fillText(className,450,120);x.drawImage(image,90,155,720,720);x.font='24px sans-serif';x.fillText('Quét QR để mở biểu mẫu tham gia lớp',450,930);x.font='bold 34px monospace';x.fillText(`MÃ LỚP: ${joinCode}`,450,990);const a=document.createElement('a');a.download=`QR-tham-gia-${joinCode}.png`;a.href=c.toDataURL('image/png');a.click();};image.src=qr;};
  return <><button className="btn btn-soft btn-sm" onClick={()=>setOpen(true)}><QrCode size={16}/> QR tham gia</button><Modal open={open} onClose={()=>setOpen(false)} title="Chia sẻ lớp học"><div className="stack center-text"><p className="small muted">QR mở trực tiếp biểu mẫu tham gia lớp, không chỉ chứa mã lớp.</p>{src?<img src={src} alt={`QR tham gia lớp ${className}`} style={{width:'min(100%,320px)',alignSelf:'center'}}/>:<div><QrCode size={100}/></div>}<div><span className="muted">Mã lớp: </span><span className="kbd">{joinCode}</span></div><div className="row-wrap" style={{justifyContent:'center'}}><button className="btn" onClick={copy}><Copy size={16}/> Sao chép link</button><button className="btn" onClick={share}><Share2 size={16}/> Chia sẻ</button><button className="btn btn-primary" onClick={download}><Download size={16}/> Tải ảnh QR</button></div></div></Modal></>;
}
