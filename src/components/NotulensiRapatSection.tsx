import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Calendar,
  ClipboardList,
  Eye,
  FileCheck2,
  Lock,
  MapPin,
  Pencil,
  Plus,
  Printer,
  Search,
  Trash2,
  Users,
} from 'lucide-react';
import {
  SekretarisDocStatus,
  SekretarisRecord,
} from '../types/sisma';
import {
  formatIndonesianDayAndDate,
  OfficialLetterhead,
  OfficialSignatureBlock,
  resolveLetterLogoUrl,
} from './OfficialLetterhead';
import {
  formatIndonesianDate,
  toLocalIsoDate,
} from './SharedUI';
import { triggerPrintDocument } from '../utils/exportHelper';

const ROMAN_MONTHS = [
  'I',
  'II',
  'III',
  'IV',
  'V',
  'VI',
  'VII',
  'VIII',
  'IX',
  'X',
  'XI',
  'XII',
];

const STATUSES: readonly SekretarisDocStatus[] = [
  'Draft',
  'Diproses',
  'Disahkan',
  'Diarsipkan',
];

const NOTULEN_CLASSIFICATION_CODE = '00.04';
const NOTULEN_CLASSIFICATION_LABEL = 'Berita Acara & Notulensi Rapat';
const LETTER_ORG_CODE = 'MHF';
const LETTER_PERIOD_CODE = 'PRD.VI';

type NotulenNatureCode = 'B' | 'P' | 'R' | 'SR';

const NOTULEN_NATURE_OPTIONS: readonly { code: NotulenNatureCode; label: string }[] = [
  { code: 'B', label: 'B — Biasa' },
  { code: 'P', label: 'P — Penting' },
  { code: 'R', label: 'R — Rahasia' },
  { code: 'SR', label: 'SR — Sangat Rahasia' },
];

const SUMMARY_MAX_LEN = 2000;
const ATTACHMENT_MAX_LEN = 500;
const A4_WIDTH_PX = 794;
const A4_MIN_HEIGHT_PX = 1123;

export interface ParsedNotulensi {
  leader: string;
  timeRange: string;
  attachment: string;
  attendees: string;
  discussion: string;
  decisions: string;
  followUp: string;
}

const SECTION_LABELS = {
  attendees: 'PESERTA / DAFTAR HADIR:',
  discussion: 'POKOK PEMBAHASAN:',
  decisions: 'KEPUTUSAN RAPAT:',
  followUp: 'TINDAK LANJUT (PIC & TARGET):',
} as const;

export function serializeNotulensiSummary(parts: {
  attendees: string;
  discussion: string;
  decisions: string;
  followUp: string;
}): string {
  const blocks: string[] = [];
  if (parts.attendees.trim()) {
    blocks.push(`${SECTION_LABELS.attendees}\n${parts.attendees.trim()}`);
  }
  if (parts.discussion.trim()) {
    blocks.push(`${SECTION_LABELS.discussion}\n${parts.discussion.trim()}`);
  }
  if (parts.decisions.trim()) {
    blocks.push(`${SECTION_LABELS.decisions}\n${parts.decisions.trim()}`);
  }
  if (parts.followUp.trim()) {
    blocks.push(`${SECTION_LABELS.followUp}\n${parts.followUp.trim()}`);
  }
  return blocks.join('\n\n');
}

export function serializeNotulensiMeta(parts: {
  leader: string;
  timeRange: string;
  attachment: string;
}): string | undefined {
  const segments: string[] = [];
  if (parts.leader.trim()) segments.push(`Pimpinan: ${parts.leader.trim()}`);
  if (parts.timeRange.trim()) segments.push(`Waktu: ${parts.timeRange.trim()}`);
  if (parts.attachment.trim()) segments.push(`Lampiran: ${parts.attachment.trim()}`);
  return segments.length > 0 ? segments.join(' | ') : undefined;
}

export function parseNotulensiRecord(record: SekretarisRecord): ParsedNotulensi {
  const rawSummary = (record.summary || '').replace(/\r\n/g, '\n');
  const rawMeta = record.attachmentNote || '';

  let leader = '';
  let timeRange = '';
  let attachment = '';

  if (rawMeta) {
    const parts = rawMeta.split(/\s*\|\s*/);
    let matchedStructuredMeta = false;
    for (const part of parts) {
      if (part.startsWith('Pimpinan:')) {
        leader = part.slice('Pimpinan:'.length).trim();
        matchedStructuredMeta = true;
      } else if (part.startsWith('Waktu:')) {
        timeRange = part.slice('Waktu:'.length).trim();
        matchedStructuredMeta = true;
      } else if (part.startsWith('Lampiran:')) {
        attachment = part.slice('Lampiran:'.length).trim();
        matchedStructuredMeta = true;
      }
    }
    if (!matchedStructuredMeta) {
      attachment = rawMeta.trim();
    }
  }

  const labelEntries = Object.entries(SECTION_LABELS) as Array<
    [keyof typeof SECTION_LABELS, string]
  >;
  const foundPositions = labelEntries
    .map(([key, label]) => ({ key, label, index: rawSummary.indexOf(label) }))
    .filter((entry) => entry.index >= 0)
    .sort((a, b) => a.index - b.index);

  if (foundPositions.length === 0) {
    return {
      leader,
      timeRange,
      attachment,
      attendees: '',
      discussion: rawSummary.trim(),
      decisions: '',
      followUp: '',
    };
  }

  const parsed: Record<keyof typeof SECTION_LABELS, string> = {
    attendees: '',
    discussion: '',
    decisions: '',
    followUp: '',
  };

  for (let i = 0; i < foundPositions.length; i += 1) {
    const current = foundPositions[i];
    const start = current.index + current.label.length;
    const end = i + 1 < foundPositions.length ? foundPositions[i + 1].index : rawSummary.length;
    parsed[current.key] = rawSummary.slice(start, end).trim();
  }

  return {
    leader,
    timeRange,
    attachment,
    ...parsed,
  };
}

function getNotulenDateParts(isoDate: string): {
  month2: string;
  romanMonth: string;
  year: number;
} {
  const parsedDate = isoDate ? new Date(`${isoDate}T00:00:00`) : new Date();
  const safeDate = Number.isNaN(parsedDate.getTime()) ? new Date() : parsedDate;
  const monthIdx = safeDate.getMonth();
  return {
    month2: String(monthIdx + 1).padStart(2, '0'),
    romanMonth: ROMAN_MONTHS[monthIdx] || 'I',
    year: safeDate.getFullYear(),
  };
}

function extractNotulenNature(docNumber?: string | null): NotulenNatureCode | null {
  const match = (docNumber || '')
    .trim()
    .match(/^(?:[^/]+\/)?(SR|B|P|R)-(\d{1,5})\//i);
  if (!match) return null;
  const upper = match[1].toUpperCase();
  if (upper === 'B' || upper === 'P' || upper === 'R' || upper === 'SR') {
    return upper;
  }
  return null;
}

function extractNotulenSequence(docNumber?: string | null): number | null {
  const trimmed = (docNumber || '').trim();
  const newFormatMatch = trimmed.match(/^(?:[^/]+\/)?(?:SR|B|P|R)-(\d{1,5})\//i);
  if (newFormatMatch) {
    const seq = Number.parseInt(newFormatMatch[1], 10);
    return Number.isFinite(seq) && seq > 0 ? seq : null;
  }
  const legacyMatch = trimmed.match(/^(\d{1,5})\//);
  if (legacyMatch) {
    const seq = Number.parseInt(legacyMatch[1], 10);
    return Number.isFinite(seq) && seq > 0 ? seq : null;
  }
  return null;
}

export function buildOfficialNotulenNumber(params: {
  natureCode?: NotulenNatureCode;
  sequenceNumber: number | string;
  isoDate: string;
}): string {
  const nature = params.natureCode || 'B';
  const rawSeq = String(params.sequenceNumber || '1').replace(/\D/g, '');
  const seq = (rawSeq || '1').padStart(3, '0');
  const { month2, year } = getNotulenDateParts(params.isoDate);
  return `${NOTULEN_CLASSIFICATION_CODE}/${nature}-${seq}/${LETTER_ORG_CODE}/${LETTER_PERIOD_CODE}/${month2}/${year}`;
}

export function buildSuggestedNotulenNumber(
  count: number,
  isoDate: string,
  natureCode: NotulenNatureCode = 'B'
): string {
  return buildOfficialNotulenNumber({
    natureCode,
    sequenceNumber: Math.max(1, count + 1),
    isoDate,
  });
}

function getStatusBadgeClass(status: SekretarisDocStatus): string {
  if (status === 'Disahkan') {
    return 'text-[#008d4c] bg-emerald-50 border-emerald-200';
  }
  if (status === 'Diproses') {
    return 'text-[#d97706] bg-amber-50 border-amber-200';
  }
  if (status === 'Diarsipkan') {
    return 'text-[#1277c9] bg-sky-50 border-sky-200';
  }
  return 'text-slate-600 bg-slate-100 border-slate-200';
}

interface NotulensiA4SheetProps {
  docNumber: string;
  title: string;
  date: string;
  timeRange?: string;
  location: string;
  leader: string;
  defaultLeader: string;
  notulis: string;
  attendees?: string;
  discussion?: string;
  decisions?: string;
  followUp?: string;
  attachment?: string;
  logoUrl?: string;
  kopSurat?: import('../types/sisma').KopSuratConfig;
  isDraftPreview?: boolean;
  printable?: boolean;
}

const NotulensiA4Sheet: React.FC<NotulensiA4SheetProps> = ({
  docNumber,
  title,
  date,
  timeRange = '',
  location,
  leader,
  defaultLeader,
  notulis,
  attendees = '',
  discussion = '',
  decisions = '',
  followUp = '',
  attachment = '',
  logoUrl = '',
  kopSurat,
  isDraftPreview = false,
  printable = false,
}) => {
  const outerRef = useRef<HTMLDivElement | null>(null);
  const frameRef = useRef<HTMLDivElement | null>(null);
  const sheetRef = useRef<HTMLElement | null>(null);

  const cleanDocNumber = docNumber.trim();
  const cleanTitle = title.trim();
  const cleanTimeRange = timeRange.trim();
  const cleanLocation = location.trim();
  const cleanLeader = leader.trim() || defaultLeader;
  const cleanNotulis = notulis.trim();
  const cleanAttendees = attendees.trim();
  const cleanDiscussion = discussion.trim();
  const cleanDecisions = decisions.trim();
  const cleanFollowUp = followUp.trim();
  const cleanAttachment = attachment.trim();

  useEffect(() => {
    const outerEl = outerRef.current;
    const frameEl = frameRef.current;
    const sheetEl = sheetRef.current;
    if (!outerEl || !frameEl || !sheetEl) return;

    const applyScale = () => {
      const availableWidth = outerEl.clientWidth;
      if (availableWidth <= 0) return;
      const scale = Math.min(1, availableWidth / A4_WIDTH_PX);
      const naturalHeight = Math.max(A4_MIN_HEIGHT_PX, sheetEl.scrollHeight);
      frameEl.style.width = `${Math.floor(A4_WIDTH_PX * scale)}px`;
      frameEl.style.height = `${Math.ceil(naturalHeight * scale)}px`;
      sheetEl.style.transform = scale < 1 ? `scale(${scale})` : 'none';
    };

    applyScale();
    const ro = new ResizeObserver(applyScale);
    ro.observe(outerEl);
    ro.observe(sheetEl);
    return () => ro.disconnect();
  }, [
    cleanDocNumber,
    cleanTitle,
    date,
    cleanTimeRange,
    cleanLocation,
    cleanLeader,
    cleanNotulis,
    cleanAttendees,
    cleanDiscussion,
    cleanDecisions,
    cleanFollowUp,
    cleanAttachment,
    logoUrl,
  ]);

  return (
    <div
      ref={outerRef}
      className="a4-preview-outer w-full flex justify-center overflow-hidden"
    >
      <div ref={frameRef} className="a4-preview-frame relative shrink-0">
        <article
          ref={sheetRef}
          className={`a4-preview-scaler ${
            printable ? 'print-container ' : ''
          }letter-print-sheet absolute top-0 left-0 origin-top-left w-[794px] min-h-[1123px] px-[67px] py-[50px] bg-white border border-slate-300 shadow-[0_2px_10px_rgba(15,23,42,0.08)] font-times text-slate-950`}
        >
          <OfficialLetterhead logoDataUrl={logoUrl} kopSurat={kopSurat} forceA4 />

          <div className="text-center mb-6">
            <h1 className="text-[20px] font-bold uppercase tracking-wide underline decoration-slate-900 underline-offset-4">
              NOTULEN RAPAT
            </h1>
            <p className="text-[13.5px] font-mono mt-1.5 text-slate-800">
              Nomor: {cleanDocNumber || '...'}
            </p>
          </div>

          <table className="w-full text-[14.5px] leading-[1.55] mb-6">
            <tbody>
              <tr>
                <td className="w-[175px] py-1 align-top font-semibold">Agenda / Perihal</td>
                <td className="w-4 py-1 align-top">:</td>
                <td className="py-1 align-top font-semibold">
                  {cleanTitle || (
                    isDraftPreview ? (
                      <span className="font-normal italic text-slate-400">
                        Judul / agenda rapat akan tampil di sini...
                      </span>
                    ) : (
                      '-'
                    )
                  )}
                </td>
              </tr>
              <tr>
                <td className="py-1 align-top">Hari / Tanggal</td>
                <td className="py-1 align-top">:</td>
                <td className="py-1 align-top">{formatIndonesianDayAndDate(date)}</td>
              </tr>
              {cleanTimeRange && (
                <tr>
                  <td className="py-1 align-top">Waktu</td>
                  <td className="py-1 align-top">:</td>
                  <td className="py-1 align-top">{cleanTimeRange}</td>
                </tr>
              )}
              <tr>
                <td className="py-1 align-top">Tempat</td>
                <td className="py-1 align-top">:</td>
                <td className="py-1 align-top">{cleanLocation || '-'}</td>
              </tr>
              <tr>
                <td className="py-1 align-top">Pimpinan Rapat</td>
                <td className="py-1 align-top">:</td>
                <td className="py-1 align-top">{cleanLeader}</td>
              </tr>
              <tr>
                <td className="py-1 align-top">Notulis</td>
                <td className="py-1 align-top">:</td>
                <td className="py-1 align-top">{cleanNotulis || '-'}</td>
              </tr>
            </tbody>
          </table>

          <div className="space-y-5 text-[15px] leading-[1.6]">
            {cleanAttendees && (
              <div className="print-avoid-break">
                <h2 className="font-bold text-[15px] uppercase tracking-wide border-b border-slate-300 pb-1 mb-2">
                  I. Peserta / Daftar Hadir
                </h2>
                <p className="whitespace-pre-wrap break-words pl-1">{cleanAttendees}</p>
              </div>
            )}

            {(cleanDiscussion || isDraftPreview) && (
              <div className="print-avoid-break">
                <h2 className="font-bold text-[15px] uppercase tracking-wide border-b border-slate-300 pb-1 mb-2">
                  {cleanAttendees ? 'II.' : 'I.'} Pokok Pembahasan
                </h2>
                {cleanDiscussion ? (
                  <p className="whitespace-pre-wrap break-words pl-1">{cleanDiscussion}</p>
                ) : (
                  <p className="italic text-slate-400 pl-1">
                    Pokok pembahasan rapat akan tampil di sini...
                  </p>
                )}
              </div>
            )}

            {(cleanDecisions || isDraftPreview) && (
              <div className="print-avoid-break">
                <h2 className="font-bold text-[15px] uppercase tracking-wide border-b border-slate-300 pb-1 mb-2">
                  Keputusan Rapat
                </h2>
                <div className="bg-slate-50 border border-slate-300 p-3 rounded-xs">
                  {cleanDecisions ? (
                    <p className="whitespace-pre-wrap break-words">{cleanDecisions}</p>
                  ) : (
                    <p className="italic text-slate-400">
                      Keputusan rapat akan tampil di sini...
                    </p>
                  )}
                </div>
              </div>
            )}

            {cleanFollowUp && (
              <div className="print-avoid-break">
                <h2 className="font-bold text-[15px] uppercase tracking-wide border-b border-slate-300 pb-1 mb-2">
                  Tindak Lanjut (PIC &amp; Target)
                </h2>
                <p className="whitespace-pre-wrap break-words pl-1">{cleanFollowUp}</p>
              </div>
            )}

            {cleanAttachment && (
              <div className="print-avoid-break pt-1">
                <p className="text-[13.5px] italic text-slate-700">
                  Catatan / Lampiran: {cleanAttachment}
                </p>
              </div>
            )}
          </div>

          <OfficialSignatureBlock
            date={date}
            secondaryLabel="Dibuat oleh,"
            secondaryTitle="Notulis"
            secondaryName={cleanNotulis || '-'}
            signerTitle="Pimpinan Rapat / Kepala Majlis"
            signerName={cleanLeader}
            forceA4
          />
        </article>
      </div>
    </div>
  );
};

interface NotulensiFormPageProps {
  editingRecord: SekretarisRecord | null;
  existingCount: number;
  existingRecords?: SekretarisRecord[];
  defaultNotulis: string;
  defaultLeader: string;
  syncedLogoUrl?: string;
  kopSurat?: import('../types/sisma').KopSuratConfig;
  onCancel: () => void;
  onSave: (payload: Omit<SekretarisRecord, 'id'>, editingId?: string) => void;
}

export const NotulensiFormPage: React.FC<NotulensiFormPageProps> = ({
  editingRecord,
  existingCount,
  existingRecords = [],
  defaultNotulis,
  defaultLeader,
  syncedLogoUrl,
  kopSurat,
  onCancel,
  onSave,
}) => {
  const initialParsed = useMemo(
    () => (editingRecord ? parseNotulensiRecord(editingRecord) : null),
    [editingRecord]
  );
  const logoUrl = resolveLetterLogoUrl(syncedLogoUrl);

  const today = toLocalIsoDate();
  const initialDate = editingRecord?.date || today;
  const initialNature: NotulenNatureCode =
    (editingRecord ? extractNotulenNature(editingRecord.docNumber) : null) || 'B';

  const nextNotulenSequence = useMemo(() => {
    let maxSeq = 0;
    for (const rec of existingRecords) {
      if (editingRecord && rec.id === editingRecord.id) continue;
      const seq = extractNotulenSequence(rec.docNumber);
      if (seq !== null && seq > maxSeq) {
        maxSeq = seq;
      }
    }
    if (maxSeq > 0) return maxSeq + 1;
    return Math.max(1, existingCount + 1);
  }, [existingRecords, existingCount, editingRecord]);

  const activeSequenceNumber = useMemo(() => {
    if (editingRecord) {
      return extractNotulenSequence(editingRecord.docNumber) || nextNotulenSequence;
    }
    return nextNotulenSequence;
  }, [editingRecord, nextNotulenSequence]);

  const [natureCode, setNatureCode] = useState<NotulenNatureCode>(initialNature);
  const [date, setDate] = useState(initialDate);
  const [docNumber, setDocNumber] = useState(() =>
    editingRecord && !extractNotulenNature(editingRecord.docNumber)
      ? editingRecord.docNumber
      : buildOfficialNotulenNumber({
          natureCode: initialNature,
          sequenceNumber: editingRecord
            ? extractNotulenSequence(editingRecord.docNumber) || nextNotulenSequence
            : nextNotulenSequence,
          isoDate: initialDate,
        })
  );
  const [status, setStatus] = useState<SekretarisDocStatus>(
    editingRecord?.status || 'Disahkan'
  );
  const [title, setTitle] = useState(editingRecord?.title || '');
  const [timeRange, setTimeRange] = useState(initialParsed?.timeRange || '');
  const [location, setLocation] = useState(
    editingRecord?.senderOrRecipient || 'Sekretariat Majlis Hijratulfata'
  );
  const [leader, setLeader] = useState(initialParsed?.leader || defaultLeader);
  const [notulis, setNotulis] = useState(editingRecord?.picName || defaultNotulis);
  const [attendees, setAttendees] = useState(initialParsed?.attendees || '');
  const [discussion, setDiscussion] = useState(initialParsed?.discussion || '');
  const [decisions, setDecisions] = useState(initialParsed?.decisions || '');
  const [followUp, setFollowUp] = useState(initialParsed?.followUp || '');
  const [attachment, setAttachment] = useState(initialParsed?.attachment || '');
  const [error, setError] = useState('');

  const previousNotulenNumber = useMemo(() => {
    const candidates = existingRecords
      .filter((rec) => {
        if (editingRecord && rec.id === editingRecord.id) return false;
        if (editingRecord) {
          const recSeq = extractNotulenSequence(rec.docNumber);
          if (recSeq !== null && recSeq >= activeSequenceNumber) return false;
        }
        return true;
      })
      .sort((a, b) => {
        const sa = extractNotulenSequence(a.docNumber) || 0;
        const sb = extractNotulenSequence(b.docNumber) || 0;
        if (sb !== sa) return sb - sa;
        const cmp = (b.date || '').localeCompare(a.date || '');
        if (cmp !== 0) return cmp;
        return b.id.localeCompare(a.id);
      });

    if (candidates.length > 0) {
      return candidates[0].docNumber;
    }
    return 'Belum ada notulen sebelumnya';
  }, [existingRecords, editingRecord, activeSequenceNumber]);

  const handleSelectNature = (nextNature: NotulenNatureCode) => {
    setNatureCode(nextNature);
    setDocNumber(
      buildOfficialNotulenNumber({
        natureCode: nextNature,
        sequenceNumber: activeSequenceNumber,
        isoDate: date,
      })
    );
  };

  const handleNotulenDateChange = (nextDate: string) => {
    setDate(nextDate);
    if (!editingRecord || Boolean(extractNotulenNature(docNumber))) {
      setDocNumber(
        buildOfficialNotulenNumber({
          natureCode,
          sequenceNumber: activeSequenceNumber,
          isoDate: nextDate,
        })
      );
    }
  };

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'smooth' });
    const prevBackHandler = window.__sismaModuleBackPress;
    window.__sismaModuleBackPress = () => {
      onCancel();
      return true;
    };
    return () => {
      if (prevBackHandler) {
        window.__sismaModuleBackPress = prevBackHandler;
      } else {
        delete window.__sismaModuleBackPress;
      }
    };
  }, [onCancel]);

  const packedSummary = useMemo(
    () =>
      serializeNotulensiSummary({
        attendees,
        discussion,
        decisions,
        followUp,
      }),
    [attendees, discussion, decisions, followUp]
  );

  const packedMeta = useMemo(
    () =>
      serializeNotulensiMeta({
        leader,
        timeRange,
        attachment,
      }) || '',
    [leader, timeRange, attachment]
  );

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!docNumber.trim() || !title.trim() || !date) {
      setError('Nomor notulen, judul/agenda rapat, dan tanggal rapat wajib diisi.');
      return;
    }
    if (!location.trim() || !notulis.trim()) {
      setError('Tempat rapat dan nama notulis wajib diisi.');
      return;
    }
    if (!discussion.trim() && !decisions.trim()) {
      setError('Isi minimal pokok pembahasan atau keputusan rapat.');
      return;
    }
    if (packedSummary.length > SUMMARY_MAX_LEN) {
      setError(
        `Total isi notulen (${packedSummary.length} karakter) melebihi batas ${SUMMARY_MAX_LEN} karakter. Mohon ringkas sedikit.`
      );
      return;
    }
    if (packedMeta.length > ATTACHMENT_MAX_LEN) {
      setError(
        `Metadata waktu/pimpinan/lampiran (${packedMeta.length} karakter) melebihi batas ${ATTACHMENT_MAX_LEN} karakter.`
      );
      return;
    }
    setError('');
    onSave(
      {
        docNumber: docNumber.trim().slice(0, 80),
        title: title.trim().slice(0, 200),
        category: 'Notulen Rapat',
        date,
        senderOrRecipient: location.trim().slice(0, 160),
        picName: notulis.trim().slice(0, 120),
        status,
        summary: packedSummary,
        attachmentNote: packedMeta || undefined,
      },
      editingRecord?.id
    );
  };

  return (
    <section data-sisma-subpage="true" className="no-print space-y-4 animate-sisma-slide-in">
      <div className="bg-white border border-slate-200/90 rounded-sm shadow-[0_1px_1px_rgba(0,0,0,0.04)] p-4 flex items-center gap-3">
        <button
          type="button"
          onClick={onCancel}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-sm transition-colors shrink-0 cursor-pointer"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>Kembali</span>
        </button>
        <div className="min-w-0">
          <p className="text-[11px] font-medium text-[#0e62a8] truncate">
            Sekretaris · Notulensi Rapat
          </p>
          <h2 className="text-sm sm:text-base font-bold text-[#222d32] truncate">
            {editingRecord ? 'Edit Notulen Rapat' : 'Buat Notulen Rapat'}
          </h2>
        </div>
      </div>

      <form
        onSubmit={handleSubmit}
        className="bg-white border border-slate-200/90 rounded-sm shadow-[0_1px_1px_rgba(0,0,0,0.04)] p-4 sm:p-6 space-y-5"
      >
        {error && (
          <div className="p-3 text-xs text-[#dd4b39] bg-red-50 border border-red-200 rounded-sm">
            {error}
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 lg:gap-6">
          <div className="lg:col-span-5 space-y-4">
            <div>
              <label
                htmlFor="sisma-prev-notulen-number"
                className="flex items-center gap-1.5 text-xs font-medium text-slate-700 mb-1"
              >
                <Lock className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                <span>Nomor Notulen Sebelumnya</span>
              </label>
              <input
                id="sisma-prev-notulen-number"
                type="text"
                value={previousNotulenNumber}
                readOnly
                disabled
                aria-readonly="true"
                className="w-full px-3 py-2.5 text-xs sm:text-sm font-mono bg-slate-100 text-slate-600 border border-slate-300 rounded-sm cursor-not-allowed select-all focus:outline-none"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-12 gap-3.5">
              <div className="sm:col-span-7">
                <label
                  htmlFor="sisma-notulen-type"
                  className="flex items-center gap-1.5 text-xs font-medium text-slate-700 mb-1"
                >
                  <Lock className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                  <span>Jenis Surat (Otomatis Kode Notulen)</span>
                </label>
                <input
                  id="sisma-notulen-type"
                  type="text"
                  value={`${NOTULEN_CLASSIFICATION_CODE} — ${NOTULEN_CLASSIFICATION_LABEL}`}
                  readOnly
                  disabled
                  aria-readonly="true"
                  className="w-full px-3 py-2.5 text-sm bg-slate-100 text-slate-700 border border-slate-300 rounded-sm cursor-not-allowed focus:outline-none"
                />
              </div>

              <div className="sm:col-span-5">
                <label
                  htmlFor="sisma-notulen-nature"
                  className="block text-xs font-medium text-slate-700 mb-1"
                >
                  Sifat Surat
                </label>
                <select
                  id="sisma-notulen-nature"
                  value={natureCode}
                  onChange={(e) =>
                    handleSelectNature(e.target.value as NotulenNatureCode)
                  }
                  className="w-full px-3 py-2.5 text-sm bg-white border border-slate-300 rounded-sm text-slate-800 focus:outline-none focus:border-[#1277c9] cursor-pointer"
                >
                  {NOTULEN_NATURE_OPTIONS.map((opt) => (
                    <option key={opt.code} value={opt.code}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-1 gap-3.5">
              <div>
                <label
                  htmlFor="sisma-notulen-number"
                  className="flex items-center gap-1.5 text-xs font-medium text-slate-700 mb-1"
                >
                  <Lock className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                  <span>Nomor Notulen</span>
                </label>
                <input
                  id="sisma-notulen-number"
                  type="text"
                  value={docNumber}
                  readOnly
                  disabled
                  aria-readonly="true"
                  className="w-full px-3 py-2.5 text-sm font-mono font-semibold bg-slate-100 text-slate-700 border border-slate-300 rounded-sm cursor-not-allowed select-all focus:outline-none"
                  required
                />
                <p className="text-[11px] text-slate-500 mt-1">
                  Terisi otomatis kode <span className="font-mono font-semibold">00.04</span> (format:{' '}
                  <span className="font-mono text-slate-600">
                    kode/sifat-urut/MHF/PRD.VI/bulan/tahun
                  </span>
                  )
                </p>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Status Notulen
                </label>
                <select
                  value={status}
                  onChange={(e) => setStatus(e.target.value as SekretarisDocStatus)}
                  className="w-full px-3 py-2.5 text-sm bg-white border border-slate-300 rounded-sm focus:outline-none focus:border-[#1277c9]"
                >
                  {STATUSES.map((st) => (
                    <option key={st} value={st}>
                      {st}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Judul / Agenda Rapat
              </label>
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Contoh: Rapat Koordinasi Persiapan Maulid Akbar"
                maxLength={200}
                className="w-full px-3 py-2.5 text-sm border border-slate-300 rounded-sm focus:outline-none focus:border-[#1277c9]"
                required
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 lg:grid-cols-1 gap-3.5">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Tanggal Rapat
                </label>
                <input
                  type="date"
                  value={date}
                  onChange={(e) => handleNotulenDateChange(e.target.value)}
                  className="w-full px-3 py-2.5 text-sm font-mono border border-slate-300 rounded-sm focus:outline-none focus:border-[#1277c9]"
                  required
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Waktu (Opsional)
                </label>
                <input
                  type="text"
                  value={timeRange}
                  onChange={(e) => setTimeRange(e.target.value)}
                  placeholder="Contoh: 19.30 - 21.30 WIB"
                  maxLength={60}
                  className="w-full px-3 py-2.5 text-sm border border-slate-300 rounded-sm focus:outline-none focus:border-[#1277c9]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Tempat / Lokasi
                </label>
                <input
                  type="text"
                  value={location}
                  onChange={(e) => setLocation(e.target.value)}
                  placeholder="Sekretariat Majlis"
                  maxLength={160}
                  className="w-full px-3 py-2.5 text-sm border border-slate-300 rounded-sm focus:outline-none focus:border-[#1277c9]"
                  required
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-1 gap-3.5">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Pimpinan Rapat / Mengetahui
                </label>
                <input
                  type="text"
                  value={leader}
                  onChange={(e) => setLeader(e.target.value)}
                  placeholder="Nama Pimpinan Rapat / Kepala Majlis"
                  maxLength={100}
                  className="w-full px-3 py-2.5 text-sm border border-slate-300 rounded-sm focus:outline-none focus:border-[#1277c9]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Notulis
                </label>
                <input
                  type="text"
                  value={notulis}
                  onChange={(e) => setNotulis(e.target.value)}
                  placeholder="Nama penulis notulen"
                  maxLength={120}
                  className="w-full px-3 py-2.5 text-sm border border-slate-300 rounded-sm focus:outline-none focus:border-[#1277c9]"
                  required
                />
              </div>
            </div>

            <div className="pt-2 border-t border-slate-100 space-y-3.5">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  I. Peserta / Daftar Hadir
                </label>
                <textarea
                  rows={2}
                  value={attendees}
                  onChange={(e) => setAttendees(e.target.value)}
                  placeholder="Contoh: 18 orang hadir (Pengurus Inti, Divisi Acara, Hadrah, Multimedia)"
                  className="w-full px-3 py-2.5 text-sm border border-slate-300 rounded-sm focus:outline-none focus:border-[#1277c9]"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  II. Pokok Pembahasan
                </label>
                <textarea
                  rows={4}
                  value={discussion}
                  onChange={(e) => setDiscussion(e.target.value)}
                  placeholder="1. Pembukaan dan evaluasi kegiatan bulan sebelumnya&#10;2. Pembagian tugas panitia dan estimasi kebutuhan anggaran&#10;3. Konfirmasi tempat dan konsumsi jamaah"
                  className="w-full px-3 py-2.5 text-sm border border-slate-300 rounded-sm focus:outline-none focus:border-[#1277c9]"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  III. Keputusan Rapat
                </label>
                <textarea
                  rows={3}
                  value={decisions}
                  onChange={(e) => setDecisions(e.target.value)}
                  placeholder="1. Acara dilaksanakan tanggal ... pukul ...&#10;2. Anggaran maksimal Rp ... menggunakan Kas Kegiatan"
                  className="w-full px-3 py-2.5 text-sm border border-slate-300 rounded-sm focus:outline-none focus:border-[#1277c9]"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  IV. Tindak Lanjut (PIC &amp; Target)
                </label>
                <textarea
                  rows={3}
                  value={followUp}
                  onChange={(e) => setFollowUp(e.target.value)}
                  placeholder="- Sekretaris: Terbitkan surat undangan (Target: Jumat)&#10;- Bendahara: Siapkan RAB & pencairan dana awal (Target: Sabtu)"
                  className="w-full px-3 py-2.5 text-sm border border-slate-300 rounded-sm focus:outline-none focus:border-[#1277c9]"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Catatan / Lampiran (Opsional)
                </label>
                <input
                  type="text"
                  value={attachment}
                  onChange={(e) => setAttachment(e.target.value)}
                  placeholder="Contoh: Daftar hadir fisik diarsipkan di map sekretariat"
                  maxLength={250}
                  className="w-full px-3 py-2.5 text-sm border border-slate-300 rounded-sm focus:outline-none focus:border-[#1277c9]"
                />
              </div>

              <div className="flex items-center justify-end">
                <span
                  className={`text-[11px] font-mono tabular-nums ${
                    packedSummary.length > SUMMARY_MAX_LEN
                      ? 'text-[#dd4b39] font-semibold'
                      : 'text-slate-400'
                  }`}
                >
                  {packedSummary.length} / {SUMMARY_MAX_LEN} karakter isi notulen
                </span>
              </div>
            </div>
          </div>

          <div className="lg:col-span-7 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold text-[#222d32]">
                Pratinjau Notulen Rapat (Kop Surat Paten)
              </span>
              <span className="text-[11px] font-mono font-medium text-slate-500 tabular-nums">
                A4 · 210 × 297 mm
              </span>
            </div>
            <div className="bg-slate-100 p-2 sm:p-4 rounded-sm border border-slate-200">
              <NotulensiA4Sheet
                docNumber={docNumber}
                title={title}
                date={date}
                timeRange={timeRange}
                location={location}
                leader={leader}
                defaultLeader={defaultLeader}
                notulis={notulis}
                attendees={attendees}
                discussion={discussion}
                decisions={decisions}
                followUp={followUp}
                attachment={attachment}
                logoUrl={logoUrl}
                kopSurat={kopSurat}
                isDraftPreview
              />
            </div>
          </div>
        </div>

        <div className="flex flex-col-reverse sm:flex-row items-stretch sm:items-center justify-end gap-2 pt-3 border-t border-slate-100">
          <button
            type="button"
            onClick={onCancel}
            className="min-h-[42px] px-4 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-sm transition-colors cursor-pointer"
          >
            Batal
          </button>
          <button
            type="submit"
            className="min-h-[42px] inline-flex items-center justify-center gap-1.5 px-5 py-2 text-xs font-semibold text-white bg-[#00a65a] hover:bg-[#008d4c] rounded-sm transition-colors cursor-pointer"
          >
            <FileCheck2 className="w-3.5 h-3.5" />
            <span>{editingRecord ? 'Simpan Perubahan' : 'Simpan & Lihat Notulen'}</span>
          </button>
        </div>
      </form>
    </section>
  );
};

interface NotulensiPreviewPageProps {
  record: SekretarisRecord;
  defaultLeader: string;
  syncedLogoUrl?: string;
  kopSurat?: import('../types/sisma').KopSuratConfig;
  canEdit: boolean;
  onBack: () => void;
  onEdit: (record: SekretarisRecord) => void;
  onDelete: (record: SekretarisRecord) => void;
  onStatusChange: (record: SekretarisRecord, status: SekretarisDocStatus) => void;
}

export const NotulensiPreviewPage: React.FC<NotulensiPreviewPageProps> = ({
  record,
  defaultLeader,
  syncedLogoUrl,
  kopSurat,
  canEdit,
  onBack,
  onEdit,
  onDelete,
  onStatusChange,
}) => {
  const parsed = useMemo(() => parseNotulensiRecord(record), [record]);
  const isTempPreview = record.id.startsWith('PREVIEW-NOT-');
  const logoUrl = resolveLetterLogoUrl(syncedLogoUrl);
  const [printFeedback, setPrintFeedback] = useState<string>('');

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'smooth' });
    const prevBackHandler = window.__sismaModuleBackPress;
    window.__sismaModuleBackPress = () => {
      onBack();
      return true;
    };
    return () => {
      if (prevBackHandler) {
        window.__sismaModuleBackPress = prevBackHandler;
      } else {
        delete window.__sismaModuleBackPress;
      }
    };
  }, [onBack]);

  return (
    <section data-sisma-subpage="true" className="space-y-3 animate-sisma-slide-in">
      <div className="no-print bg-white border border-slate-200/90 rounded-sm shadow-[0_1px_1px_rgba(0,0,0,0.04)] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-sm transition-colors shrink-0 cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Kembali</span>
          </button>
          <div className="min-w-0">
            <p className="text-xs font-mono text-slate-500 truncate">
              {record.docNumber}
            </p>
            <h2 className="text-sm font-semibold text-[#222d32] truncate">
              {record.title}
            </h2>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {canEdit && !isTempPreview && (
            <>
              <button
                type="button"
                onClick={() => onEdit(record)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-[#f39c12] hover:bg-[#d9870a] rounded-sm transition-colors cursor-pointer"
              >
                <Pencil className="w-3.5 h-3.5" />
                <span>Edit</span>
              </button>
              <button
                type="button"
                onClick={() => onDelete(record)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-[#dd4b39] hover:bg-[#c63e2d] rounded-sm transition-colors cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Hapus</span>
              </button>
            </>
          )}
          <button
            type="button"
            onClick={() => {
              void triggerPrintDocument(`Notulen-${record.docNumber || 'Majlis'}`).then((res) => {
                if (!res.ok && res.message) {
                  setPrintFeedback(res.message);
                } else {
                  setPrintFeedback('');
                }
              });
            }}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white bg-[#1277c9] hover:bg-[#0e62a8] rounded-sm transition-colors cursor-pointer"
          >
            <Printer className="w-3.5 h-3.5" />
            <span>Cetak / Simpan PDF</span>
          </button>
        </div>
      </div>

      {printFeedback && (
        <div className="no-print p-2.5 text-xs text-[#dd4b39] bg-red-50 border border-red-200 rounded-sm">
          {printFeedback}
        </div>
      )}

      {canEdit && !isTempPreview && (
        <div className="no-print bg-white border border-slate-200/90 rounded-sm px-4 py-2.5 flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs text-slate-600">Status Notulen:</span>
          <div className="flex flex-wrap items-center gap-1.5">
            {STATUSES.map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => onStatusChange(record, st)}
                className={`px-2.5 py-1 text-xs font-medium rounded-sm border transition-colors cursor-pointer ${
                  record.status === st
                    ? 'bg-[#1277c9] text-white border-[#1277c9]'
                    : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                }`}
              >
                {st}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Printable A4 Notulensi Sheet */}
      <div className="no-print-bg rounded-sm bg-slate-100/80 border border-slate-200 p-2 sm:p-4">
        <NotulensiA4Sheet
          docNumber={record.docNumber}
          title={record.title}
          date={record.date}
          timeRange={parsed.timeRange}
          location={record.senderOrRecipient}
          leader={parsed.leader}
          defaultLeader={defaultLeader}
          notulis={record.picName}
          attendees={parsed.attendees}
          discussion={parsed.discussion}
          decisions={parsed.decisions}
          followUp={parsed.followUp}
          attachment={parsed.attachment}
          logoUrl={logoUrl}
          kopSurat={kopSurat}
          printable
        />
      </div>
    </section>
  );
};

interface NotulensiListSectionProps {
  records: SekretarisRecord[];
  canEdit: boolean;
  onCreate: () => void;
  onView: (record: SekretarisRecord) => void;
  onEdit: (record: SekretarisRecord) => void;
  onDelete: (record: SekretarisRecord) => void;
}

export const NotulensiListSection: React.FC<NotulensiListSectionProps> = ({
  records,
  canEdit,
  onCreate,
  onView,
  onEdit,
  onDelete,
}) => {
  const [searchQuery, setSearchQuery] = useState('');

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const sorted = [...records].sort((a, b) => b.date.localeCompare(a.date));
    if (!q) return sorted;
    return sorted.filter(
      (item) =>
        item.docNumber.toLowerCase().includes(q) ||
        item.title.toLowerCase().includes(q) ||
        item.senderOrRecipient.toLowerCase().includes(q) ||
        item.picName.toLowerCase().includes(q) ||
        item.summary.toLowerCase().includes(q)
    );
  }, [records, searchQuery]);

  return (
    <section className="no-print bg-white border border-slate-200/90 rounded-sm shadow-[0_1px_1px_rgba(0,0,0,0.04)] overflow-hidden">
      <div className="px-4 py-3.5 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div className="flex items-start gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-sm bg-amber-50 border border-amber-200 text-[#d97706] flex items-center justify-center shrink-0">
            <ClipboardList className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h3 className="text-sm font-bold text-[#222d32]">Notulensi Rapat</h3>
              <span className="text-[11px] font-semibold font-mono px-1.5 py-0.5 rounded-sm bg-slate-100 text-slate-600 tabular-nums">
                {records.length}
              </span>
            </div>
            <p className="text-xs text-slate-500 mt-0.5">
              Arsip ringkasan pembahasan, keputusan rapat, dan tindak lanjut PIC
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {records.length > 0 && (
            <div className="flex items-center border border-slate-300 rounded-sm overflow-hidden bg-white focus-within:border-[#1277c9]">
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Cari agenda rapat..."
                aria-label="Cari notulensi rapat"
                className="w-36 sm:w-44 px-2.5 py-1.5 text-xs text-slate-800 placeholder:text-slate-400 focus:outline-none"
              />
              <span className="px-2 py-1.5 bg-slate-100 text-slate-500 border-l border-slate-300">
                <Search className="w-3.5 h-3.5" />
              </span>
            </div>
          )}

          {canEdit && (
            <button
              type="button"
              onClick={onCreate}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-[#d97706] hover:bg-[#b45309] rounded-sm transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Buat Notulen</span>
            </button>
          )}
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className="py-8 px-4 text-center">
          <p className="text-xs sm:text-sm font-medium text-slate-600">
            {searchQuery.trim()
              ? 'Tidak ada notulen rapat yang sesuai pencarian.'
              : 'Belum ada notulen rapat yang dicatat.'}
          </p>
          <p className="text-xs text-slate-400 mt-1">
            {canEdit
              ? 'Catat hasil rapat lengkap dengan keputusan dan tindak lanjut agar rapi dan mudah dicetak.'
              : 'Notulen rapat resmi akan tampil di sini setelah dibuat oleh Sekretaris.'}
          </p>
        </div>
      ) : (
        <div className="divide-y divide-slate-100">
          {filtered.map((item) => {
            const parsed = parseNotulensiRecord(item);
            const snippet = parsed.decisions || parsed.discussion || item.summary;
            return (
              <div
                key={item.id}
                className="px-4 py-3.5 flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3 hover:bg-slate-50/70 transition-colors"
              >
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-[11px] font-medium text-slate-500">
                      {item.docNumber}
                    </span>
                    <span
                      className={`text-[11px] font-medium px-1.5 py-0.5 border rounded-sm ${getStatusBadgeClass(
                        item.status
                      )}`}
                    >
                      {item.status}
                    </span>
                  </div>

                  <p className="text-sm font-semibold text-[#222d32] break-words">
                    {item.title}
                  </p>

                  {snippet && (
                    <p className="text-xs text-slate-600 line-clamp-2 whitespace-pre-line">
                      {snippet}
                    </p>
                  )}

                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 pt-0.5 text-[11px] text-slate-500">
                    <span className="inline-flex items-center gap-1">
                      <Calendar className="w-3 h-3 shrink-0" />
                      <span>
                        {formatIndonesianDate(item.date)}
                        {parsed.timeRange ? ` · ${parsed.timeRange}` : ''}
                      </span>
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <MapPin className="w-3 h-3 shrink-0" />
                      <span className="truncate max-w-[180px]">{item.senderOrRecipient}</span>
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <Users className="w-3 h-3 shrink-0" />
                      <span>Notulis: {item.picName}</span>
                    </span>
                  </div>
                </div>

                <div className="flex items-center gap-1.5 shrink-0 sm:pt-1">
                  <button
                    type="button"
                    onClick={() => onView(item)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-white bg-[#1277c9] hover:bg-[#0e62a8] rounded-sm transition-colors cursor-pointer"
                  >
                    <Eye className="w-3.5 h-3.5" />
                    <span>Lihat / PDF</span>
                  </button>
                  {canEdit && (
                    <>
                      <button
                        type="button"
                        onClick={() => onEdit(item)}
                        title="Edit notulen"
                        aria-label={`Edit notulen ${item.title}`}
                        className="p-1.5 rounded-sm bg-[#f39c12] hover:bg-[#d9870a] text-white transition-colors cursor-pointer"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onDelete(item)}
                        title="Hapus notulen"
                        aria-label={`Hapus notulen ${item.title}`}
                        className="p-1.5 rounded-sm bg-[#dd4b39] hover:bg-[#c63e2d] text-white transition-colors cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
};
