"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";
import { createKarya, deleteKarya, saveShowcaseItem, setShowcaseStatus, syncShowcase } from "@/app/actions/showcase";
import { useFeedback } from "@/components/ui/feedback";
import Icon from "@/components/ui/icon";
import type { ShowcaseKind, ShowcaseRow, ShowcaseStatus } from "@/lib/showcase";

const STATUS_LABEL: Record<ShowcaseStatus, string> = { pending: "Menunggu", published: "Tayang", hidden: "Disembunyikan" };
const INPUT = "w-full border border-[#CFE2EE] bg-white px-2 py-1 text-xs text-foreground";

type Form = { title: string; description: string; link_url: string; image_url: string; creator_name: string; featured: boolean; sort_order: string };
const toForm = (item?: ShowcaseRow): Form => ({
  title: item?.title ?? "",
  description: item?.description ?? "",
  link_url: item?.link_url ?? "",
  image_url: item?.image_url ?? "",
  creator_name: item?.creator_name ?? "",
  featured: item?.featured ?? false,
  sort_order: String(item?.sort_order ?? 0),
});
const toInput = (form: Form) => ({ ...form, sort_order: Number(form.sort_order) });

function Field({ label, value, onChange, multiline = false, placeholder }: { label: string; value: string; onChange: (value: string) => void; multiline?: boolean; placeholder?: string }) {
  return (
    <label className="block text-[11px] text-secondary">
      {label}
      {multiline ? (
        <textarea className={INPUT} rows={3} value={value} placeholder={placeholder} onChange={(event) => onChange(event.target.value)} />
      ) : (
        <input className={INPUT} value={value} placeholder={placeholder} onChange={(event) => onChange(event.target.value)} />
      )}
    </label>
  );
}

/** The fields an admin may edit. Repos only override text and link; a karya also has an image and a creator. */
function Editor({ kind, form, setForm }: { kind: ShowcaseKind; form: Form; setForm: (form: Form) => void }) {
  const set = (key: keyof Form) => (value: string) => setForm({ ...form, [key]: value });
  const isKarya = kind === "karya";
  return (
    <div className="grid gap-2 sm:grid-cols-2">
      <Field label={isKarya ? "Judul" : "Judul (kosong = nama repo)"} value={form.title} onChange={set("title")} />
      <Field label={isKarya ? "Tautan karya (https://)" : "URL web (kosong = dari GitHub)"} value={form.link_url} onChange={set("link_url")} placeholder="https://" />
      <div className="sm:col-span-2">
        <Field label={isKarya ? "Deskripsi" : "Deskripsi (kosong = dari GitHub)"} value={form.description} onChange={set("description")} multiline />
      </div>
      {isKarya && <Field label="Gambar (https://, opsional)" value={form.image_url} onChange={set("image_url")} placeholder="https://" />}
      {isKarya && <Field label="Pembuat" value={form.creator_name} onChange={set("creator_name")} />}
      <Field label="Urutan (kecil tampil dulu)" value={form.sort_order} onChange={set("sort_order")} />
      <label className="inline-flex items-center gap-1.5 self-end text-[11px] text-foreground">
        <input type="checkbox" checked={form.featured} onChange={() => setForm({ ...form, featured: !form.featured })} />
        Unggulan (tampil paling atas)
      </label>
    </div>
  );
}

function ItemCard({ item, busy, onStatus, onSave, onDelete }: { item: ShowcaseRow; busy: boolean; onStatus: (status: ShowcaseStatus) => void; onSave: (form: Form) => Promise<boolean>; onDelete: () => void }) {
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState<Form>(() => toForm(item));
  const isKarya = item.kind === "karya";
  const name = item.title?.trim() || item.repo_name || "(tanpa judul)";

  return (
    <li className="px-card bg-white p-4 space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="font-display text-sm font-bold text-foreground">{name}</h3>
          <p className="text-[11px] text-secondary">
            {isKarya
              ? item.creator_name ?? "Tanpa pembuat"
              : `${item.gh_stars ?? 0} bintang${item.gh_language ? ` · ${item.gh_language}` : ""}${(item.gh_topics ?? []).length > 0 ? ` · ${(item.gh_topics ?? []).join(", ")}` : ""}`}
          </p>
          {item.gh_missing && <p className="text-[11px] font-semibold text-amber-800">Tidak ada lagi di GitHub (diarsipkan, dihapus, atau jadi privat). Tidak tampil di web.</p>}
        </div>
        <span className="px-chip bg-surface-alt px-2 py-0.5 text-[10px] font-bold text-muara-ocean">{STATUS_LABEL[item.status]}</span>
      </div>

      <div className="flex flex-wrap gap-2">
        {item.status !== "published" && (
          <button type="button" disabled={busy} onClick={() => onStatus("published")} className="px-btn px-3 py-1 text-[11px] font-bold disabled:opacity-50">
            Setujui
          </button>
        )}
        {item.status !== "hidden" && (
          <button type="button" disabled={busy} onClick={() => onStatus("hidden")} className="px-btn-ghost px-3 py-1 text-[11px] font-bold disabled:opacity-50">
            Sembunyikan
          </button>
        )}
        <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} className="px-btn-ghost px-3 py-1 text-[11px] font-bold">
          {open ? "Tutup" : "Sunting"}
        </button>
        {isKarya && (
          <button type="button" disabled={busy} onClick={onDelete} className="px-btn-ghost px-3 py-1 text-[11px] font-bold text-rose-800 disabled:opacity-50">
            Hapus
          </button>
        )}
      </div>

      {open && (
        <div className="space-y-2 border-t border-dashed border-[#CFE2EE] pt-3">
          <Editor kind={item.kind} form={form} setForm={setForm} />
          <button
            type="button"
            disabled={busy}
            onClick={async () => {
              if (await onSave(form)) setOpen(false);
            }}
            className="px-btn px-4 py-1.5 text-[11px] font-bold disabled:opacity-50"
          >
            Simpan
          </button>
        </div>
      )}
    </li>
  );
}

/** Curating what the public Project and Karya pages show. Nothing is public until it is approved here. */
export default function ShowcaseAdmin({ initialItems }: { initialItems: ShowcaseRow[] }) {
  const router = useRouter();
  const { confirm, notify } = useFeedback();
  const [tab, setTab] = useState<ShowcaseKind>("project");
  const [busy, setBusy] = useState(false);
  const [draft, setDraft] = useState<Form>(() => toForm());
  const items = initialItems.filter((item) => item.kind === tab);
  const count = (kind: ShowcaseKind) => initialItems.filter((item) => item.kind === kind).length;

  const run = async (task: () => Promise<{ success: boolean; error?: string }>, doneText: string) => {
    setBusy(true);
    const result = await task();
    setBusy(false);
    notify(result.success ? { tone: "success", title: doneText } : { tone: "error", title: "Gagal", message: result.error });
    if (result.success) router.refresh();
    return result.success;
  };

  const sync = async () => {
    setBusy(true);
    const result = await syncShowcase();
    setBusy(false);
    if (!result.success) return notify({ tone: "error", title: "Gagal memperbarui dari GitHub", message: result.error });
    notify({ tone: "success", title: "Repo diperbarui", message: `${result.inserted} repo baru (menunggu), ${result.updated} diperbarui, ${result.missing} tidak ditemukan lagi.` });
    router.refresh();
  };

  const remove = async (item: ShowcaseRow) => {
    const ok = await confirm({ title: "Hapus karya ini?", message: `"${item.title ?? ""}" dihapus permanen.`, confirmLabel: "Hapus" });
    if (ok) await run(() => deleteKarya(item.id), "Karya dihapus");
  };

  return (
    <section className="space-y-4" aria-label="Showcase">
      <div role="tablist" className="flex gap-2">
        {(["project", "karya"] as const).map((kind) => (
          <button key={kind} role="tab" type="button" aria-selected={tab === kind} onClick={() => setTab(kind)} className={`${tab === kind ? "px-btn" : "px-btn-ghost"} px-4 py-1.5 text-xs font-bold`}>
            {kind === "project" ? "Repo" : "Karya"} ({count(kind)})
          </button>
        ))}
      </div>

      {tab === "project" ? (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-xs text-secondary">Repo publik org yang baru muncul berstatus Menunggu. Deskripsi, topik, URL web, dan bintang diambil dari GitHub; judul dan deskripsi bisa kamu timpa.</p>
          <button type="button" disabled={busy} onClick={sync} className="px-btn-ghost inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold disabled:opacity-50">
            <Icon name="sync" className={`h-3.5 w-3.5 text-muara-ocean ${busy ? "animate-spin" : ""}`} />
            <span>Perbarui dari GitHub</span>
          </button>
        </div>
      ) : (
        <div className="px-card bg-white p-4 space-y-2">
          <h2 className="font-display text-sm font-bold text-foreground">Tambah karya</h2>
          <Editor kind="karya" form={draft} setForm={setDraft} />
          <button
            type="button"
            disabled={busy}
            onClick={async () => {
              if (await run(() => createKarya(toInput(draft)), "Karya ditambahkan (menunggu persetujuan)")) setDraft(toForm());
            }}
            className="px-btn px-4 py-1.5 text-[11px] font-bold disabled:opacity-50"
          >
            Tambah
          </button>
        </div>
      )}

      {items.length === 0 ? (
        <p className="text-sm text-secondary">{tab === "project" ? "Belum ada repo. Klik Perbarui dari GitHub." : "Belum ada karya."}</p>
      ) : (
        <ul className="grid gap-3 lg:grid-cols-2">
          {items.map((item) => (
            <ItemCard
              key={item.id}
              item={item}
              busy={busy}
              onStatus={(status) => run(() => setShowcaseStatus(item.id, status), status === "published" ? "Disetujui" : "Disembunyikan")}
              onSave={(form) => run(() => saveShowcaseItem(item.id, toInput(form)), "Tersimpan")}
              onDelete={() => remove(item)}
            />
          ))}
        </ul>
      )}
    </section>
  );
}
