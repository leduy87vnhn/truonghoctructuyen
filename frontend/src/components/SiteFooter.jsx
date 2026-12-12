import { Mail } from 'lucide-react';

/** Dòng thông tin tác giả nhỏ ở góc dưới bên phải trang. */
export default function SiteFooter({ floating = false }) {
  return (
    <footer className={`site-footer ${floating ? 'floating' : ''}`}>
      © {new Date().getFullYear()} Lớp Học Trực Tuyến · Lê Duy ·{' '}
      <a href="mailto:leduy.work.official@gmail.com"><Mail size={12} /> leduy.work.official@gmail.com</a>
    </footer>
  );
}
