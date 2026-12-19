import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { BellRing, Eye, EyeOff, ImagePlus, KeyRound, Lock, LogOut, MailCheck, UserRound } from 'lucide-react';
import { api } from '../api.js';
import { useAuth } from '../auth.jsx';
import { AsyncButton, Avatar, Field, PageHead, useErrorText, useToast } from '../ui.jsx';
import { LangSwitch } from './Auth.jsx';

function PasswordField({ autoComplete, ...props }) {
  const [visible, setVisible] = useState(false);
  return <div className="input-icon">
    <Lock size={18} />
    <input className="input password-input" type={visible ? 'text' : 'password'} autoComplete={autoComplete} {...props} />
    <button type="button" className="password-toggle" onClick={() => setVisible((value) => !value)} aria-label={visible ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'} title={visible ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}>
      {visible ? <EyeOff size={18} /> : <Eye size={18} />}
    </button>
  </div>;
}

export default function Settings() {
  const { t } = useTranslation();
  const { user, refresh, logout } = useAuth();
  const toast = useToast();
  const errText = useErrorText();
  const [profile, setProfile] = useState({ fullName: user.full_name, phone: user.phone || '' });
  const [pw, setPw] = useState({ currentPassword: '', newPassword: '', confirm: '' });
  const [pending, setPending] = useState(null);
  const [avatarUploading, setAvatarUploading] = useState(false);
  const [contact, setContact] = useState({ email: '', challengeId: '', code: '', destination: '' });
  const [pushEnabled, setPushEnabled] = useState(typeof Notification !== 'undefined' && Notification.permission === 'granted');

  const enablePush = async () => {
    try {
      if (!('serviceWorker' in navigator) || !('PushManager' in window)) throw new Error('Trình duyệt không hỗ trợ Web Push');
      const cfg = await api.get('/v1/web-push/config');
      if (!cfg.enabled) throw new Error('Máy chủ chưa cấu hình VAPID');
      if (await Notification.requestPermission() !== 'granted') throw new Error('Bạn chưa cho phép thông báo');
      const reg = await navigator.serviceWorker.register('/sw.js');
      const bytes = Uint8Array.from(atob(cfg.publicKey.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
      const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: bytes });
      await api.post('/v1/web-push/subscriptions', sub.toJSON());
      setPushEnabled(true); toast.success('Đã bật thông báo trên trình duyệt này.');
    } catch (e) { toast.error(e.code ? errText(e) : e.message); }
  };

  const saveProfile = async () => {
    try {
      await api.patch('/auth/me', { fullName: profile.fullName });
      await refresh();
      toast.success(t('common.saved'));
    } catch (e) {
      toast.error(errText(e));
    }
  };

  // Ảnh đại diện: chỉ lưu ảnh cuối — server tự xóa ảnh cũ khi nhận ảnh mới.
  const uploadAvatar = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/heic', 'image/heif'].includes(file.type)) {
      return toast.error('Ảnh đại diện phải là JPG, PNG, WEBP, GIF hoặc HEIC.');
    }
    setAvatarUploading(true);
    try {
      const form = new FormData();
      form.append('avatar', file);
      await api.upload('/auth/me/avatar', form);
      await refresh();
      toast.success('Đã cập nhật ảnh đại diện.');
    } catch (err) {
      toast.error(errText(err));
    } finally {
      setAvatarUploading(false);
    }
  };

  const changePw = async () => {
    if (pw.newPassword !== pw.confirm) return toast.error(t('errors.PASSWORD_MISMATCH'));
    try {
      const r = await api.post('/auth/change-password', { currentPassword: pw.currentPassword, newPassword: pw.newPassword });
      setPw({ currentPassword: '', newPassword: '', confirm: '' });
      if (r.pending) setPending(r.email);
      else toast.success(t('auth.passwordChanged'));
    } catch (e) {
      toast.error(errText(e));
    }
  };

  return (
    <div className="stack" style={{ maxWidth: 640 }}>
      <PageHead title={t('nav.settings')} />
      <div className="card row">
        <Avatar name={user.full_name} src={user.avatar_url} />
        <div className="grow">
          <div className="bold">{user.full_name}</div>
          <div className="small muted">{user.email}</div>
        </div>
        <div className="stack" style={{ alignItems: 'flex-end', gap: 4 }}>
          <label className="btn btn-soft" style={{ cursor: avatarUploading ? 'default' : 'pointer', opacity: avatarUploading ? 0.6 : 1 }}>
            <ImagePlus size={16} /> {avatarUploading ? 'Đang tải…' : 'Ảnh đại diện'}
            <input type="file" accept="image/*" hidden onChange={uploadAvatar} disabled={avatarUploading} />
          </label>
          <span className="xs muted">Chỉ lưu ảnh gần nhất.</span>
        </div>
      </div>

      <div className="card stack">
        <h3 className="row"><UserRound size={18} /> {t('settings.profile')}</h3>
        <Field label={t('auth.fullName')}>
          <input className="input" value={profile.fullName} onChange={(e) => setProfile({ ...profile, fullName: e.target.value })} />
        </Field>
        <Field label={t('settings.phone')}>
          <input className="input" value={profile.phone} readOnly disabled />
          <span className="xs muted">Việc đổi số điện thoại cần xác thực liên hệ mới.</span>
        </Field>
        <AsyncButton className="btn btn-primary" onClick={saveProfile}>{t('common.save')}</AsyncButton>
      </div>

      <div className="card stack">
        <h3 className="row"><MailCheck size={18} /> Thay đổi email đăng nhập</h3>
        {!contact.challengeId ? <><p className="small muted">Email mới chỉ có hiệu lực sau khi nhập mã gửi tới chính địa chỉ đó.</p><Field label="Email mới"><input className="input" type="email" value={contact.email} onChange={e=>setContact({...contact,email:e.target.value})}/></Field><AsyncButton className="btn btn-soft" disabled={!contact.email.includes('@')} onClick={async()=>{try{const x=await api.post('/auth/contact-change/request',{kind:'email',value:contact.email});setContact(v=>({...v,challengeId:x.challengeId,destination:x.destination}));}catch(e){toast.error(errText(e));}}}>Gửi mã xác nhận</AsyncButton></>:<><div className="ai-box small">Mã đã gửi tới {contact.destination}</div><Field label="Mã 6 chữ số"><input className="input code-big" inputMode="numeric" maxLength={6} value={contact.code} onChange={e=>setContact({...contact,code:e.target.value.replace(/\D/g,'')})}/></Field><AsyncButton className="btn btn-primary" disabled={contact.code.length!==6} onClick={async()=>{try{await api.post('/auth/contact-change/confirm',{challengeId:contact.challengeId,code:contact.code});toast.success('Email đã đổi. Vui lòng đăng nhập lại.');await logout();}catch(e){toast.error(errText(e));}}}>Xác nhận thay đổi</AsyncButton></>}
      </div>

      <div className="card stack">
        <h3>{t('settings.language')}</h3>
        <LangSwitch />
      </div>

      <div className="card stack">
        <h3 className="row"><BellRing size={18}/> Thông báo trình duyệt</h3>
        <p className="small muted">Nhận nhắc lịch và thông báo lớp học ngay cả khi không mở trang.</p>
        <AsyncButton className="btn btn-soft" onClick={enablePush} disabled={pushEnabled}>{pushEnabled ? 'Đã bật trên thiết bị này' : 'Bật thông báo'}</AsyncButton>
      </div>

      <div className="card stack">
        <h3 className="row"><KeyRound size={18} /> {t('settings.changePassword')}</h3>
        {pending ? (
          <div className="ai-box row">
            <MailCheck color="var(--green)" />
            <div className="small">{t('settings.confirmEmailSent', { email: pending })}</div>
          </div>
        ) : (
          <>
            <p className="small muted">{t('settings.changePasswordNote')}</p>
            <Field label={t('auth.currentPassword')}>
              <PasswordField autoComplete="current-password" value={pw.currentPassword} onChange={(e) => setPw({ ...pw, currentPassword: e.target.value })} />
            </Field>
            <Field label={t('auth.newPassword')} hint={t('auth.passwordHint')}>
              <PasswordField autoComplete="new-password" value={pw.newPassword} onChange={(e) => setPw({ ...pw, newPassword: e.target.value })} />
            </Field>
            <Field label={t('auth.confirmPassword')}>
              <PasswordField autoComplete="new-password" value={pw.confirm} onChange={(e) => setPw({ ...pw, confirm: e.target.value })} />
            </Field>
            <AsyncButton className="btn btn-soft" onClick={changePw} disabled={!pw.currentPassword || pw.newPassword.length < 12}>
              {t('settings.sendConfirm')}
            </AsyncButton>
          </>
        )}
      </div>

      <button className="btn btn-danger btn-block" onClick={logout}><LogOut size={18} /> {t('auth.logout')}</button>
    </div>
  );
}
