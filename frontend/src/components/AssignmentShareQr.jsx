import { useEffect, useState } from 'react';
import { Copy, Download, QrCode } from 'lucide-react';
import QRCode from 'qrcode';
import { Modal, useToast } from '../ui.jsx';

export default function AssignmentShareQr({ token, title, compact = false }) {
  const [open, setOpen] = useState(false), [src, setSrc] = useState('');
  const toast = useToast();
  const url = `${window.location.origin}/do-bai/${token}`;
  useEffect(() => { if (open) QRCode.toDataURL(url, { width: 360, margin: 2, errorCorrectionLevel: 'M' }).then(setSrc); }, [open, url]);
  const copy = async () => { await navigator.clipboard.writeText(url); toast.success('Đã sao chép link làm bài.'); };
  const download = async () => {
    const qr = await QRCode.toDataURL(url, { width: 720, margin: 3, errorCorrectionLevel: 'H' });
    const image = new Image();
    image.onload = () => { const c = document.createElement('canvas'); c.width = 900; c.height = 1050; const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.fillStyle = '#111827'; x.textAlign = 'center'; x.font = 'bold 34px sans-serif'; x.fillText('LÀM / NỘP BÀI', 450, 65); x.font = '28px sans-serif'; x.fillText(title.slice(0, 48), 450, 115); x.drawImage(image, 90, 150, 720, 720); x.font = '20px sans-serif'; x.fillText('Quét QR để mở bài tập', 450, 925); x.font = '16px sans-serif'; x.fillText(url.slice(0, 90), 450, 970); const a = document.createElement('a'); a.download = `QR-bai-tap-${token.slice(0, 8)}.png`; a.href = c.toDataURL('image/png'); a.click(); }; image.src = qr;
  };
  return <><button className={`btn btn-soft ${compact ? 'btn-icon btn-sm' : 'btn-sm'}`} title="QR làm bài" onClick={(e) => { e.stopPropagation(); setOpen(true); }}><QrCode size={16} />{!compact && ' QR làm bài'}</button><Modal open={open} onClose={() => setOpen(false)} title="Chia sẻ bài tập"><div className="stack center-text"><p className="small muted">Phụ huynh hoặc học sinh có thể mở link để làm bài hay tải ảnh bài làm mà không cần tài khoản.</p>{src && <img src={src} alt="QR làm bài" style={{ width: 'min(100%,320px)', alignSelf: 'center' }} />}<div className="card-flat small" style={{ wordBreak: 'break-all' }}>{url}</div><div className="row-wrap" style={{ justifyContent: 'center' }}><button className="btn" onClick={copy}><Copy size={16} /> Sao chép link</button><button className="btn btn-primary" onClick={download}><Download size={16} /> Tải ảnh QR</button></div></div></Modal></>;
}
