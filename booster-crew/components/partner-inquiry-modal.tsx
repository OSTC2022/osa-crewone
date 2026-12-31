"use client";

import { useState } from "react";

import { CrewModal } from "@/components/crew-modal";
import { useI18n } from "@/components/i18n/locale-provider";

const INQUIRY_TYPES = ["입점", "협찬", "할인쿠폰", "광고"] as const;
const INQUIRY_TYPE_KEY: Record<(typeof INQUIRY_TYPES)[number], string> = { 입점: "typeListing", 협찬: "typeSponsor", 할인쿠폰: "typeCoupon", 광고: "typeAd" };

/** /shop 상단 [🤝 입점·제휴 문의] 버튼 + 접수 모달 */
export function PartnerInquiryModal({
  triggerClassName = "btn-primary !px-3.5 !py-2 !text-[12px]",
}: {
  /** 트리거 버튼(🤝 입점·제휴 문의)에 덧붙일 클래스 — 컴팩트 헤더용 크기 조절 */
  triggerClassName?: string;
} = {}) {
    const { m } = useI18n();
  const pt = m.partner;
  const [open, setOpen] = useState(false);
  const [companyName, setCompanyName] = useState("");
  const [contactName, setContactName] = useState("");
  const [contactInfo, setContactInfo] = useState("");
  const [inquiryType, setInquiryType] = useState<(typeof INQUIRY_TYPES)[number]>("입점");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  function resetForm() {
    setCompanyName("");
    setContactName("");
    setContactInfo("");
    setInquiryType("입점");
    setMessage("");
    setError(null);
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    setError(null);
    setBusy(true);
    try {
      const res = await fetch("/api/shop/inquiries", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ companyName, contactName, contactInfo, inquiryType, message }),
      });
      const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
      if (!res.ok || data.ok !== true) {
        throw new Error(typeof data.error === "string" ? data.error : pt.errSubmit);
      }
      setDone(true);
      resetForm();
    } catch (err) {
      setError(err instanceof Error ? err.message : pt.errSubmit);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <button
        type="button"
        data-testid="shop-partner-inquiry-open"
        onClick={() => {
          setDone(false);
          setError(null);
          setOpen(true);
        }}
        className={triggerClassName}
      >
        {pt.trigger}
      </button>

      <CrewModal
        open={open}
        onOpenChange={(next) => {
          if (!busy) setOpen(next);
          if (!next) setDone(false);
        }}
        maxWidthClass="max-w-lg"
        title={pt.title}
        description={pt.description}
      >
        {done ? (
          <div className="space-y-3 text-center" data-testid="partner-inquiry-done">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-emerald-50 text-[22px]">
              ✅
            </div>
            <p className="text-[15px] font-extrabold text-slate-900">{pt.doneTitle}</p>
            <p className="text-[12.5px] leading-relaxed text-slate-500">
              {pt.doneBody}
            </p>
            <button
              type="button"
              data-testid="partner-inquiry-close"
              className="btn-primary !px-4 !py-2 !text-[12.5px]"
              onClick={() => {
                setDone(false);
                setOpen(false);
              }}
            >
              {pt.ok}
            </button>
          </div>
        ) : (
          <form className="space-y-3" data-testid="partner-inquiry-form" onSubmit={submit}>
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label htmlFor="pi-company" className="mb-1 block text-[12px] font-bold text-slate-700">
                  {pt.company} <span className="text-rose-500">*</span>
                </label>
                <input
                  id="pi-company"
                  data-testid="partner-inquiry-company"
                  className="field"
                  required
                  maxLength={80}
                  placeholder={pt.companyPh}
                  value={companyName}
                  onChange={(e) => setCompanyName(e.target.value)}
                />
              </div>
              <div>
                <label htmlFor="pi-contact-name" className="mb-1 block text-[12px] font-bold text-slate-700">
                  {pt.contactName} <span className="text-rose-500">*</span>
                </label>
                <input
                  id="pi-contact-name"
                  data-testid="partner-inquiry-contact"
                  className="field"
                  required
                  maxLength={40}
                  placeholder={pt.contactNamePh}
                  value={contactName}
                  onChange={(e) => setContactName(e.target.value)}
                />
              </div>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label htmlFor="pi-contact-info" className="mb-1 block text-[12px] font-bold text-slate-700">
                  {pt.contactInfo} <span className="text-rose-500">*</span>
                </label>
                <input
                  id="pi-contact-info"
                  data-testid="partner-inquiry-info"
                  className="field"
                  required
                  maxLength={120}
                  placeholder={pt.contactInfoPh}
                  value={contactInfo}
                  onChange={(e) => setContactInfo(e.target.value)}
                />
              </div>
              <div>
                <label htmlFor="pi-type" className="mb-1 block text-[12px] font-bold text-slate-700">
                  {pt.type}
                </label>
                <select
                  id="pi-type"
                  data-testid="partner-inquiry-type"
                  className="field"
                  value={inquiryType}
                  onChange={(e) => setInquiryType(e.target.value as (typeof INQUIRY_TYPES)[number])}
                >
                  {INQUIRY_TYPES.map((t) => (
                    <option key={t} value={t}>
                      {(pt as unknown as Record<string, string>)[INQUIRY_TYPE_KEY[t]] ?? t}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <div>
              <label htmlFor="pi-message" className="mb-1 block text-[12px] font-bold text-slate-700">
                {pt.message} <span className="text-rose-500">*</span>
              </label>
              <textarea
                id="pi-message"
                data-testid="partner-inquiry-message"
                className="field min-h-24 resize-y"
                required
                rows={4}
                maxLength={2000}
                placeholder={pt.messagePh}
                value={message}
                onChange={(e) => setMessage(e.target.value)}
              />
            </div>
            {error ? (
              <p
                data-testid="partner-inquiry-error"
                className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-[12px] font-semibold text-rose-600"
              >
                {error}
              </p>
            ) : null}
            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                className="btn-ghost !px-3.5 !py-2 !text-[12px]"
                disabled={busy}
                onClick={() => setOpen(false)}
              >
                {pt.cancel}
              </button>
              <button
                type="submit"
                data-testid="partner-inquiry-submit"
                className="btn-primary !px-4 !py-2 !text-[12.5px]"
                disabled={
                  busy ||
                  companyName.trim().length < 2 ||
                  contactName.trim().length < 1 ||
                  contactInfo.trim().length < 3 ||
                  message.trim().length < 5
                }
              >
                {busy ? pt.submitting : pt.submit}
              </button>
            </div>
          </form>
        )}
      </CrewModal>
    </>
  );
}
