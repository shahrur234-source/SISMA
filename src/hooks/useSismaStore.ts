import { useEffect, useState } from 'react';
import { INITIAL_SISMA_STATE } from '../data/initialData';
import {
  ActivityRecord,
  AdminProfile,
  ArisanExpense,
  ArisanParticipant,
  AssetRecord,
  MemberRecord,
  SismaState,
  VisitorRecord,
} from '../types/sisma';

const STORAGE_KEY = 'sisma_hijratulfata_v1';

let idSequence = 0;

function generateUniqueId(prefix: string, usedIds: Set<string>): string {
  let candidate = '';
  do {
    idSequence += 1;
    const rand = Math.random().toString(36).slice(2, 6).toUpperCase();
    candidate = `${prefix}-${Date.now().toString().slice(-4)}-${idSequence}${rand}`;
  } while (usedIds.has(candidate));
  usedIds.add(candidate);
  return candidate;
}

function ensureUniqueIds<T extends { id: string }>(items: T[], prefix: string): T[] {
  const seen = new Set<string>();
  return items.map((item) => {
    if (item.id && !seen.has(item.id)) {
      seen.add(item.id);
      return item;
    }
    return {
      ...item,
      id: generateUniqueId(prefix, seen),
    };
  });
}

function loadInitialState(): SismaState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return INITIAL_SISMA_STATE;
    const parsed = JSON.parse(raw) as Partial<SismaState>;
    const hydratedMembers = Array.isArray(parsed.members)
      ? parsed.members.map((m) => {
          if (typeof m.arrearsAmount === 'number') return m;
          const seed = INITIAL_SISMA_STATE.members.find((s) => s.id === m.id);
          return {
            ...m,
            arrearsAmount: seed?.arrearsAmount ?? 0,
            arrearsNote: m.arrearsNote ?? seed?.arrearsNote ?? '',
          };
        })
      : INITIAL_SISMA_STATE.members;
    return {
      profile: { ...INITIAL_SISMA_STATE.profile, ...(parsed.profile ?? {}) },
      activities: Array.isArray(parsed.activities) ? parsed.activities : INITIAL_SISMA_STATE.activities,
      members: hydratedMembers,
      assets: Array.isArray(parsed.assets) ? parsed.assets : INITIAL_SISMA_STATE.assets,
      visitors: Array.isArray(parsed.visitors) ? parsed.visitors : INITIAL_SISMA_STATE.visitors,
      arisan: parsed.arisan && Array.isArray(parsed.arisan.participants) && parsed.arisan.participants.length >= 8
        ? {
            ...INITIAL_SISMA_STATE.arisan,
            ...parsed.arisan,
            participants: ensureUniqueIds(parsed.arisan.participants, 'ARS'),
            expenses: Array.isArray(parsed.arisan.expenses)
              ? ensureUniqueIds(parsed.arisan.expenses, 'EXP')
              : INITIAL_SISMA_STATE.arisan.expenses ?? [],
            contributionAmount:
              parsed.arisan.contributionAmount && parsed.arisan.contributionAmount !== 100000
                ? parsed.arisan.contributionAmount
                : INITIAL_SISMA_STATE.arisan.contributionAmount,
          }
        : INITIAL_SISMA_STATE.arisan,
    };
  } catch {
    return INITIAL_SISMA_STATE;
  }
}

export function useSismaStore() {
  const [state, setState] = useState<SismaState>(loadInitialState);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
      // Ignore storage quota errors gracefully
    }
  }, [state]);

  const updateProfile = (profile: AdminProfile) => {
    setState((prev) => ({ ...prev, profile }));
  };

  // Activities CRUD
  const addActivity = (item: Omit<ActivityRecord, 'id'>) => {
    const numericId = Math.floor(69281 + Math.random() * 9000).toString();
    setState((prev) => ({
      ...prev,
      activities: [{ ...item, id: numericId }, ...prev.activities],
    }));
  };

  const updateActivity = (updated: ActivityRecord) => {
    setState((prev) => ({
      ...prev,
      activities: prev.activities.map((a) => (a.id === updated.id ? updated : a)),
    }));
  };

  const deleteActivity = (id: string) => {
    setState((prev) => ({
      ...prev,
      activities: prev.activities.filter((a) => a.id !== id),
    }));
  };

  // Members CRUD
  const addMember = (item: Omit<MemberRecord, 'id'>) => {
    const nextNum = state.members.length + 1;
    const id = `AGT-${String(nextNum).padStart(3, '0')}-${Date.now().toString().slice(-3)}`;
    setState((prev) => ({
      ...prev,
      members: [{ ...item, id }, ...prev.members],
    }));
  };

  const updateMember = (updated: MemberRecord) => {
    setState((prev) => ({
      ...prev,
      members: prev.members.map((m) => (m.id === updated.id ? updated : m)),
    }));
  };

  const deleteMember = (id: string) => {
    setState((prev) => ({
      ...prev,
      members: prev.members.filter((m) => m.id !== id),
    }));
  };

  // Assets CRUD
  const addAsset = (item: Omit<AssetRecord, 'id'>) => {
    const id = `AST-${Date.now().toString().slice(-4)}`;
    setState((prev) => ({
      ...prev,
      assets: [{ ...item, id }, ...prev.assets],
    }));
  };

  const updateAsset = (updated: AssetRecord) => {
    setState((prev) => ({
      ...prev,
      assets: prev.assets.map((a) => (a.id === updated.id ? updated : a)),
    }));
  };

  const deleteAsset = (id: string) => {
    setState((prev) => ({
      ...prev,
      assets: prev.assets.filter((a) => a.id !== id),
    }));
  };

  // Visitors CRUD
  const addVisitor = (item: Omit<VisitorRecord, 'id'>) => {
    const id = `TM-${Date.now().toString().slice(-4)}`;
    setState((prev) => ({
      ...prev,
      visitors: [{ ...item, id }, ...prev.visitors],
    }));
  };

  const updateVisitor = (updated: VisitorRecord) => {
    setState((prev) => ({
      ...prev,
      visitors: prev.visitors.map((v) => (v.id === updated.id ? updated : v)),
    }));
  };

  const deleteVisitor = (id: string) => {
    setState((prev) => ({
      ...prev,
      visitors: prev.visitors.filter((v) => v.id !== id),
    }));
  };

  // Arisan CRUD & Payment
  const addArisanParticipant = (item: Omit<ArisanParticipant, 'id'>) => {
    setState((prev) => {
      const usedIds = new Set(prev.arisan.participants.map((p) => p.id));
      const id = generateUniqueId('ARS', usedIds);
      return {
        ...prev,
        arisan: {
          ...prev.arisan,
          participants: [
            ...prev.arisan.participants,
            { ...item, id },
          ],
        },
      };
    });
  };

  const toggleArisanPaid = (
    id: string,
    method?: 'Tunai' | 'QRIS' | 'Transfer',
    date?: string
  ) => {
    setState((prev) => ({
      ...prev,
      arisan: {
        ...prev.arisan,
        participants: prev.arisan.participants.map((p) => {
          if (p.id !== id) return p;
          const nextPaid = !p.paid;
          return {
            ...p,
            paid: nextPaid,
            paymentMethod: nextPaid ? (method ?? p.paymentMethod ?? 'Tunai') : undefined,
            paidDate: nextPaid
              ? (date || p.paidDate || new Date().toISOString().slice(0, 10))
              : undefined,
          };
        }),
      },
    }));
  };

  const toggleArisanMonthlyCheck = (
    id: string,
    monthKey: string,
    slotIndex: number,
    date?: string,
    isActiveMonth = true
  ) => {
    if (slotIndex < 0 || slotIndex > 1) return;
    setState((prev) => ({
      ...prev,
      arisan: {
        ...prev.arisan,
        participants: prev.arisan.participants.map((p) => {
          if (p.id !== id) return p;
          const prevChecks = p.monthlyChecks?.[monthKey];
          const nextRow: (string | null)[] = [0, 1].map((i) =>
            prevChecks && prevChecks[i] ? prevChecks[i] : null
          );
          const isCurrentlyChecked = Boolean(nextRow[slotIndex]);
          const fallbackDate = date || new Date().toISOString().slice(0, 10);
          nextRow[slotIndex] = isCurrentlyChecked ? null : fallbackDate;

          const nextMonthlyChecks: Record<string, (string | null)[]> = {
            ...(p.monthlyChecks || {}),
            [monthKey]: nextRow,
          };

          const filledDates = nextRow.filter((v): v is string => Boolean(v));
          const latestDate =
            filledDates.length > 0
              ? [...filledDates].sort()[filledDates.length - 1]
              : undefined;

          return {
            ...p,
            monthlyChecks: nextMonthlyChecks,
            ...(isActiveMonth
              ? {
                  paid: filledDates.length === 2,
                  paymentMethod:
                    filledDates.length > 0 ? (p.paymentMethod ?? 'Tunai') : undefined,
                  paidDate: latestDate,
                }
              : {}),
          };
        }),
      },
    }));
  };

  const deleteArisanParticipant = (id: string) => {
    setState((prev) => ({
      ...prev,
      arisan: {
        ...prev.arisan,
        participants: prev.arisan.participants.filter((p) => p.id !== id),
      },
    }));
  };

  const addArisanExpense = (item: Omit<ArisanExpense, 'id'>) => {
    setState((prev) => {
      const existing = prev.arisan.expenses || [];
      const usedIds = new Set(existing.map((e) => e.id));
      const id = generateUniqueId('EXP', usedIds);
      return {
        ...prev,
        arisan: {
          ...prev.arisan,
          expenses: [{ ...item, id }, ...existing],
        },
      };
    });
  };

  const deleteArisanExpense = (id: string) => {
    setState((prev) => ({
      ...prev,
      arisan: {
        ...prev.arisan,
        expenses: (prev.arisan.expenses || []).filter((e) => e.id !== id),
      },
    }));
  };

  const updateArisanConfig = (contributionAmount: number, periodLabel: string) => {
    setState((prev) => ({
      ...prev,
      arisan: {
        ...prev.arisan,
        contributionAmount,
        periodLabel,
      },
    }));
  };

  const startNextArisanRound = (nextPeriodLabel: string) => {
    setState((prev) => ({
      ...prev,
      arisan: {
        ...prev.arisan,
        currentRound: prev.arisan.currentRound + 1,
        periodLabel: nextPeriodLabel,
        participants: prev.arisan.participants.map((p) => ({ ...p, paid: false })),
      },
    }));
  };

  const resetArisanCycle = (newPeriodLabel: string) => {
    setState((prev) => ({
      ...prev,
      arisan: {
        ...prev.arisan,
        currentRound: 1,
        periodLabel: newPeriodLabel,
        participants: prev.arisan.participants.map((p) => ({
          ...p,
          paid: false,
        })),
      },
    }));
  };

  const resetAllData = () => {
    setState(INITIAL_SISMA_STATE);
  };

  return {
    state,
    updateProfile,
    addActivity,
    updateActivity,
    deleteActivity,
    addMember,
    updateMember,
    deleteMember,
    addAsset,
    updateAsset,
    deleteAsset,
    addVisitor,
    updateVisitor,
    deleteVisitor,
    addArisanParticipant,
    toggleArisanPaid,
    toggleArisanMonthlyCheck,
    deleteArisanParticipant,
    addArisanExpense,
    deleteArisanExpense,
    updateArisanConfig,
    startNextArisanRound,
    resetArisanCycle,
    resetAllData,
  };
}
