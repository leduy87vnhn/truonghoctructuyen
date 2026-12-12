import { useState } from 'react';
import { api, download } from '../api.js';
import { useAuth } from '../auth.jsx';
import { AsyncButton, Empty, Field, PageHead, Spinner, fmtDate, fmtDateTime, useApi, useErrorText, useToast } from '../ui.jsx';
import { PlanBadge, daysLeft, expiringSoon } from '../components/PlanBadge.jsx';

const money = (value) => value == null ? 'Miễn phí' : `${Number(value).toLocaleString('vi-VN')} ₫/năm`;
const statusText = { AWAITING_PAYMENT: 'Chờ thanh toán', SUBMITTED: 'Đã gửi duyệt', IN_REVIEW: 'Đang duyệt', NEEDS_INFO: 'Cần bổ sung', APPROVED: 'Đã duyệt', REJECTED: 'Từ chối', ACTIVE: 'Đang dùng', DRAFT: 'Bản nháp', RETIRED: 'Ngừng áp dụng' };

export default function Subscription() {
  const { isAdmin } = useAuth();
  const [tab, setTab] = useState('mine');
  return (
    <div className="stack">
      <PageHead title="Gói dịch vụ" desc="Quản lý quyền lợi, thanh toán và hạn mức AI." />
      {isAdmin && <div className="tabs">
        <button className={`tab ${tab === 'mine' ? 'active' : ''}`} onClick={() => setTab('mine')}>Gói của tôi</button>
        <button className={`tab ${tab === 'payments' ? 'active' : ''}`} onClick={() => setTab('payments')}>Duyệt thanh toán</button>
        <button className={`tab ${tab === 'plans' ? 'active' : ''}`} onClick={() => setTab('plans')}>Cấu hình gói</button>
        <button className={`tab ${tab === 'usage' ? 'active' : ''}`} onClick={() => setTab('usage')}>Sử dụng AI</button>
      </div>}
      {tab === 'mine' && <MyPlan />}
      {tab === 'payments' && <PaymentReview />}
      {tab === 'plans' && <PlanConfig />}
      {tab === 'usage' && <Usage />}
    </div>
  );
}

function MyPlan() {
  const mine = useApi('/v1/me/subscription');
  const plans = useApi('/v1/plans');
  const toast = useToast();
  const errorText = useErrorText();
  const [evidenceFor, setEvidenceFor] = useState(null);
  const [claim, setClaim] = useState({ reference: '', amount: '', file: null });
  if (mine.loading || plans.loading) return <Spinner />;
  if (mine.error || plans.error) return <div className="error-box">{errorText(mine.error || plans.error)}</div>;
  const current = mine.data.subscription;
  const open = mine.data.requests.find(x => ['AWAITING_PAYMENT', 'NEEDS_INFO', 'SUBMITTED', 'IN_REVIEW'].includes(x.status));
  const upload = async () => {
    try {
      const form = new FormData();
      form.append('file', claim.file);
      form.append('claimedReference', claim.reference);
      form.append('claimedAmountVnd', claim.amount);
      await api.upload(`/v1/upgrade-requests/${evidenceFor.id}/evidence/upload`, form);
      await api.post(`/v1/upgrade-requests/${evidenceFor.id}/submit`);
      toast.success('Đã gửi minh chứng để quản trị viên duyệt.');
      setEvidenceFor(null); setClaim({ reference: '', amount: '', file: null }); mine.reload();
    } catch (e) { toast.error(errorText(e)); }
  };
  return <>
    <CurrentPlanCard current={current} />
    <div className="grid grid-3">
      {plans.data.map(plan => <div className="card stack" key={plan.plan_version_id}>
        <div><h3>{plan.name}</h3><div className="bold">{money(plan.annual_price_vnd)}</div></div>
        <div className="stack gap-sm">{plan.features.filter(f => f.enabled).map(f => <div className="small" key={f.featureCode}>✓ {f.featureCode}</div>)}</div>
        {plan.code !== 'FREE' && (current?.plan_version_id !== plan.plan_version_id || current?.ends_at) && <AsyncButton className="btn btn-primary" disabled={!!open} onClick={async () => { try { const r = await api.post('/v1/upgrade-requests', { planVersionId: plan.plan_version_id }); setEvidenceFor(r); setClaim(x => ({ ...x, amount: String(r.quoted_vnd) })); await mine.reload(); } catch (e) { toast.error(errorText(e)); } }}>{current?.plan_version_id === plan.plan_version_id ? 'Gia hạn thêm 1 năm' : 'Đăng ký gói'}</AsyncButton>}
      </div>)}
    </div>
    {evidenceFor && <div className="card stack">
      <h3>Gửi minh chứng thanh toán</h3>
      <div className="ai-box small">Nội dung chuyển khoản: <b>{evidenceFor.reference}</b> · Số tiền: <b>{money(evidenceFor.quoted_vnd).replace('/năm', '')}</b></div>
      <Field label="Mã/nội dung giao dịch"><input className="input" value={claim.reference} onChange={e => setClaim({ ...claim, reference: e.target.value })} /></Field>
      <Field label="Số tiền đã chuyển"><input className="input" type="number" min="0" value={claim.amount} onChange={e => setClaim({ ...claim, amount: e.target.value })} /></Field>
      <Field label="Ảnh minh chứng"><input className="input" type="file" accept="image/*" onChange={e => setClaim({ ...claim, file: e.target.files?.[0] || null })} /></Field>
      <AsyncButton className="btn btn-primary" disabled={!claim.file || !claim.reference || !claim.amount} onClick={upload}>Tải lên và gửi duyệt</AsyncButton>
    </div>}
    {!!mine.data.requests.length && <div className="card stack"><h3>Lịch sử yêu cầu</h3>{mine.data.requests.map(x => <div className="row list-row" key={x.id}><div className="grow"><b>{x.plan_name}</b><div className="small muted">{x.reference} · {fmtDateTime(x.created_at)}</div></div><span className="badge">{statusText[x.status] || x.status}</span></div>)}</div>}
  </>;
}

function CurrentPlanCard({ current }) {
  const left = daysLeft(current);
  const total = current?.starts_at && current?.ends_at ? Math.max(1, Math.ceil((new Date(current.ends_at) - new Date(current.starts_at)) / 86400000)) : null;
  const pct = total && left != null ? Math.min(100, Math.max(0, Math.round((left / total) * 100))) : null;
  const soon = expiringSoon(current);
  return (
    <div className="card stack">
      <div className="row" style={{ flexWrap: 'wrap', gap: 12 }}>
        <div className="grow">
          <div className="small muted">Gói hiện tại</div>
          <h2 className="row" style={{ gap: 10 }}><PlanBadge plan={current} /> <span className="xs muted" style={{ fontWeight: 400 }}>{current?.code === 'FREE' ? 'Gói cơ bản' : 'Gói trả phí'}</span></h2>
        </div>
        {left == null ? (
          <div style={{ textAlign: 'right' }}><div className="bold">Không giới hạn</div><div className="xs muted">thời gian sử dụng</div></div>
        ) : (
          <div style={{ textAlign: 'right' }}>
            <div style={{ fontSize: 28, fontWeight: 800, lineHeight: 1, color: soon ? 'var(--red)' : undefined }}>{left}</div>
            <div className="xs muted">ngày còn lại</div>
          </div>
        )}
      </div>
      {left != null && <>
        {pct != null && <div style={{ height: 8, borderRadius: 999, background: 'var(--line, #e5e7eb)', overflow: 'hidden' }}><div style={{ width: `${pct}%`, height: '100%', background: soon ? 'var(--red)' : 'var(--primary)' }} /></div>}
        <div className="small muted">
          {current.starts_at && <>Bắt đầu {fmtDate(current.starts_at)} · </>}Hết hạn <b>{fmtDateTime(current.ends_at)}</b>
        </div>
        {soon && <div className="form-error">{left === 0 ? 'Gói hết hạn trong hôm nay.' : `Gói sẽ hết hạn sau ${left} ngày.`} Sau khi hết hạn, tài khoản tự chuyển về gói Standard. Đăng ký gia hạn bên dưới để không bị gián đoạn.</div>}
      </>}
    </div>
  );
}

function PaymentReview() {
  const data = useApi('/v1/admin/upgrade-requests?status=SUBMITTED');
  const toast = useToast(); const errorText = useErrorText();
  if (data.loading) return <Spinner />;
  if (!data.data?.length) return <Empty title="Không có thanh toán chờ duyệt" />;
  const decide = async (item, decision) => { try { await api.post(`/v1/admin/upgrade-requests/${item.id}/review`, { decision, version: item.row_version, verifiedReference: decision === 'APPROVE' ? item.evidence[0]?.reference : null, verifiedAmountVnd: decision === 'APPROVE' ? Number(item.evidence[0]?.amount) : null, reason: decision === 'APPROVE' ? '' : 'Quản trị viên yêu cầu kiểm tra lại minh chứng.' }); toast.success('Đã cập nhật yêu cầu.'); data.reload(); } catch (e) { toast.error(errorText(e)); } };
  return <div className="stack">{data.data.map(item => <div className="card stack" key={item.id}><div className="row"><div className="grow"><h3>{item.full_name} · {item.plan_name}</h3><div className="small muted">{item.email} · {item.reference} · {money(item.quoted_vnd).replace('/năm', '')}</div></div></div>{item.evidence.map(e => <button className="btn btn-soft" key={e.id} onClick={() => download(`/v1/payment-evidence/${e.id}/file`, `minh-chung-${e.id}`)}>Xem minh chứng · {e.reference} · {Number(e.amount).toLocaleString('vi-VN')} ₫</button>)}<div className="row"><AsyncButton className="btn btn-primary" onClick={() => decide(item, 'APPROVE')}>Duyệt</AsyncButton><AsyncButton className="btn btn-soft" onClick={() => decide(item, 'NEEDS_INFO')}>Yêu cầu bổ sung</AsyncButton><AsyncButton className="btn btn-danger" onClick={() => decide(item, 'REJECT')}>Từ chối</AsyncButton></div></div>)}</div>;
}

function PlanConfig() {
  const data = useApi('/v1/admin/plan-versions');
  const toast = useToast(); const errorText = useErrorText();
  const [form, setForm] = useState({ planCode: 'VIP', annualPriceVnd: 499000, features: 'AI_ASSISTANT', provider: 'OPENAI', model: '', quotaUnits: 1000 });
  const create = async () => { try { await api.post('/v1/admin/plan-versions', { planCode: form.planCode, annualPriceVnd: Number(form.annualPriceVnd), features: form.features.split(',').map(x => x.trim()).filter(Boolean).map(featureCode => ({ featureCode, enabled: true, limits: {} })), routing: [{ capability: 'ASSISTANT', provider: form.provider, model: form.model || null, quotaUnits: Number(form.quotaUnits) }] }); toast.success('Đã tạo bản nháp mới.'); data.reload(); } catch (e) { toast.error(errorText(e)); } };
  const activate = async row => { try { const p = await api.post(`/v1/admin/plan-versions/${row.id}/preview`); await api.post(`/v1/admin/plan-versions/${row.id}/activate`, { previewHash: p.previewHash, version: row.row_version }); toast.success('Đã kích hoạt phiên bản gói.'); data.reload(); } catch (e) { toast.error(errorText(e)); } };
  return <div className="stack"><div className="card stack"><h3>Tạo phiên bản gói</h3><div className="grid grid-3"><Field label="Gói"><select className="input" value={form.planCode} onChange={e => setForm({ ...form, planCode: e.target.value })}><option>FREE</option><option>VIP</option><option>SUPER_VIP</option></select></Field><Field label="Giá năm (VND)"><input className="input" type="number" value={form.annualPriceVnd} onChange={e => setForm({ ...form, annualPriceVnd: e.target.value })} /></Field><Field label="Hạn mức AI"><input className="input" type="number" value={form.quotaUnits} onChange={e => setForm({ ...form, quotaUnits: e.target.value })} /></Field></div><Field label="Mã tính năng (phân cách bằng dấu phẩy)"><input className="input" value={form.features} onChange={e => setForm({ ...form, features: e.target.value })} /></Field><div className="grid grid-2"><Field label="Nhà cung cấp AI"><select className="input" value={form.provider} onChange={e => setForm({ ...form, provider: e.target.value })}><option>DISABLED</option><option>LOCAL</option><option>OPENAI</option></select></Field><Field label="Model (không bắt buộc)"><input className="input" value={form.model} onChange={e => setForm({ ...form, model: e.target.value })} /></Field></div><AsyncButton className="btn btn-primary" onClick={create}>Tạo bản nháp</AsyncButton></div><div className="card stack"><h3>Các phiên bản</h3>{data.loading ? <Spinner /> : data.data?.map(row => <div className="row list-row" key={row.id}><div className="grow"><b>{row.name} · v{row.version}</b><div className="small muted">{money(row.annual_price_vnd)} · {row.features.length} tính năng · {row.routing.length} chính sách AI</div></div><span className="badge">{statusText[row.status] || row.status}</span>{row.status === 'DRAFT' && <AsyncButton className="btn btn-primary btn-sm" onClick={() => activate(row)}>Xem trước & kích hoạt</AsyncButton>}</div>)}</div></div>;
}

function Usage() {
  const data = useApi('/v1/admin/ai-usage');
  if (data.loading) return <Spinner />;
  if (!data.data?.length) return <Empty title="Chưa có dữ liệu sử dụng AI" />;
  return <div className="card table-wrap"><table><thead><tr><th>Tài khoản</th><th>Kỳ</th><th>Khả năng</th><th>Đã dùng</th><th>Đã giữ chỗ</th></tr></thead><tbody>{data.data.map(x => <tr key={x.id}><td><b>{x.full_name}</b><div className="small muted">{x.email}</div></td><td>{x.period_key}</td><td>{x.capability}</td><td>{x.used}</td><td>{x.reserved}</td></tr>)}</tbody></table></div>;
}
