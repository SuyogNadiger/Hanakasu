import React, {
  useState,
  useEffect,
  useMemo,
  useRef,
  useCallback,
} from "react";
import {
  INITIAL_APP_DATA,
  hasLegacyFinancialPresets,
  removeLegacyFinancialPresets,
} from "./data/defaults";
import {
  computeFinancialState,
  getCurrentMonthKey,
  getTodayISO,
  getNextAutopayDateISO,
  getMonthlyExpenseAfterTransactionChange,
  getCreditCardBalanceAfterTransactionChange,
  formatDateDisplay,
  formatINR,
  parseLocalDateISO,
  triggerWorkableAlert,
} from "./engine/financeEngine";
import {
  saveUserData,
  subscribeToUserData,
} from "./data/userDataRepository";
import Sidebar from "./components/Sidebar";
import Header from "./components/Header";
import TransactionModal from "./components/TransactionModal";
import ProfileModal from "./components/ProfileModal";
import OverviewView from "./views/OverviewView";
import TransactionsView from "./views/TransactionsView";
import AccountsView from "./views/AccountsView";
import GoalsView from "./views/GoalsView";
import ReportsView from "./views/ReportsView";
import AutopayAlertsView from "./views/AutopayAlertsView";
import CategoriesView from "./views/CategoriesView";
import { Lock, BellRing, Plus, Fingerprint } from "lucide-react";
import { authenticateWithBiometric } from "./utils/biometricUnlock";
import {
  applyLinkedContributionChange,
  linkLegacyContributionTransactions,
} from "./engine/linkedContributions";
import {
  hasUnresolvedDataConflict,
  serializeSyncData,
} from "./data/syncConflict";

const STORAGE_KEY = "hanakasu_manntri_v4";
const LEGACY_OWNER_UID_KEY = `${STORAGE_KEY}_legacy_owner_uid`;
const APP_UNLOCK_IDLE_TIMEOUT_MS = 2 * 60 * 60 * 1000;
const APP_TABS = new Set([
  "overview",
  "transactions",
  "accounts",
  "categories",
  "goals",
  "reports",
  "autopay",
  "profile",
]);

function getAppActivityStorageKey(uid) {
  return `${STORAGE_KEY}:unlock-activity:${uid}`;
}

function hasRecentAppActivity(uid) {
  const lastActivity = Number(
    localStorage.getItem(getAppActivityStorageKey(uid)),
  );
  return (
    Number.isFinite(lastActivity) &&
    lastActivity > 0 &&
    Date.now() - lastActivity < APP_UNLOCK_IDLE_TIMEOUT_MS
  );
}

function getTabFromHash() {
  const tab = window.location.hash.slice(1);
  return APP_TABS.has(tab) ? tab : "overview";
}

function getLegacyImportStatus(uid, hasLegacyData, ownerUid) {
  if (!hasLegacyData || ownerUid === uid) return "hidden";
  return ownerUid ? "claimed" : "available";
}

function getSyncErrorMessage(error, action = "sync") {
  if (error?.code === "permission-denied") {
    return "Firestore denied access. Publish this project's firestore.rules and confirm the signed-in email is verified. Then sign out and back in.";
  }
  if (error?.code === "unauthenticated") {
    return "Your sign-in expired. Sign out and sign back in to sync.";
  }
  if (error?.code === "failed-precondition" || error?.code === "not-found") {
    return "Cloud Firestore is not available for this Firebase project. Create or enable its Firestore database, then retry.";
  }
  if (error?.code === "unavailable" || error?.code === "network-request-failed") {
    return "Cloud sync is temporarily unavailable. Check your connection and retry.";
  }
  return error?.message || `Unable to ${action} your cloud data.`;
}

function formatSyncTimestamp(value) {
  const timestamp = Number(value);
  return Number.isFinite(timestamp) && timestamp > 0
    ? new Date(timestamp).toLocaleString()
    : "No saved changes recorded";
}

function getSyncSnapshotSummary(snapshot) {
  const activeAccounts = (snapshot?.accounts || []).filter(
    (account) => !account.isArchived,
  ).length;
  return `${(snapshot?.transactions || []).length} ledger entries · ${activeAccounts} active accounts · ${(snapshot?.goals || []).length} goals · ${(snapshot?.investments || []).length} holdings`;
}

function normalizeAppData(parsed, user) {
  const parsedData = { ...parsed };
  delete parsedData.syncRevision;
  const cleanedData = removeLegacyFinancialPresets({
    ...INITIAL_APP_DATA,
    ...parsedData,
  });
  const normalized = linkLegacyContributionTransactions(cleanedData);
  const emergencyReserves = (Array.isArray(parsed?.emergencyReserves)
    ? parsed.emergencyReserves
    : [
        parsed?.emergencyReserve
          ? { id: "reserve_default", ...INITIAL_APP_DATA.emergencyReserve, ...parsed.emergencyReserve }
          : {
              id: "reserve_default",
              name: "Emergency Reserve",
              sourceAccountId: "liquid_mf",
              amount: computeFinancialState(normalized, getCurrentMonthKey()).liquidMfBalance,
            },
      ]).map((reserve, index) => ({
        ...reserve,
        id: reserve.id || (index === 0 ? "reserve_default" : `reserve_${index}`),
      }));
  const emergencyReserve = emergencyReserves[0] || {
    ...INITIAL_APP_DATA.emergencyReserve,
    amount: 0,
  };

  return {
    ...normalized,
    accounts: normalized.accounts.filter((account) => account.type !== "liquid_mf"),
    emergencyReserve,
    emergencyReserves,
    profile: {
      ...INITIAL_APP_DATA.profile,
      ...(parsed?.profile || {}),
      email: user.email || "",
      emailVerified: Boolean(user.emailVerified),
    },
    settings: { ...INITIAL_APP_DATA.settings, ...(parsed?.settings || {}) },
    lastUpdated: Number(parsed?.lastUpdated) || 0,
  };
}

function adjustEmergencyReserves(reserves, oldTransaction, newTransaction) {
  const reserveIdFor = (transaction) =>
    transaction?.emergencyReserveId ||
    reserves.find((reserve) => reserve.id === "reserve_default")?.id ||
    reserves[0]?.id;
  const effectFor = (transaction, reserveId) => {
    if (!transaction || reserveIdFor(transaction) !== reserveId) return 0;
    const amount = Number(transaction.amount) || 0;
    return (transaction.isEmergencyReserveContribution ? amount : 0) -
      (transaction.isEmergencyReserveWithdrawal ? amount : 0);
  };

  return reserves.map((reserve) => {
    const delta =
      effectFor(newTransaction, reserve.id) -
      effectFor(oldTransaction, reserve.id);
    return delta
      ? {
          ...reserve,
          amount: Math.max(0, Number((Number(reserve.amount || 0) + delta).toFixed(2))),
        }
      : reserve;
  });
}

function createDefaultUserData(user) {
  const accountName =
    user.displayName || user.email?.split("@")[0] || "User";
  return normalizeAppData({
    ...INITIAL_APP_DATA,
    profile: {
      ...INITIAL_APP_DATA.profile,
      name: accountName,
      email: user.email || "",
      emailVerified: Boolean(user.emailVerified),
    },
    lastUpdated: 0,
  }, user);
}

export default function App({ user, onSignOut }) {
  const [startWithTransactionShortcut] = useState(
    () => new URLSearchParams(window.location.search).get("action") === "new-transaction",
  );
  const storageKey = `${STORAGE_KEY}:${user.uid}`;
  const [legacyImportStatus, setLegacyImportStatus] = useState(() => {
    const hasScopedData = Boolean(localStorage.getItem(storageKey));
    const hasLegacyData = Boolean(localStorage.getItem(STORAGE_KEY));
    if (hasScopedData || !hasLegacyData) return "hidden";
    if (localStorage.getItem(LEGACY_OWNER_UID_KEY)) {
      return getLegacyImportStatus(
        user.uid,
        hasLegacyData,
        localStorage.getItem(LEGACY_OWNER_UID_KEY),
      );
    }
    return "checking";
  });
  const [data, setData] = useState(() => {
    const saved = localStorage.getItem(storageKey);
    if (saved) {
      try {
        return normalizeAppData(JSON.parse(saved), user);
      } catch {
        return createDefaultUserData(user);
      }
    }
    return createDefaultUserData(user);
  });
  const [dataReady, setDataReady] = useState(() =>
    Boolean(localStorage.getItem(storageKey)) || !navigator.onLine,
  );

  const [syncStatus, setSyncStatus] = useState("syncing");
  const [syncError, setSyncError] = useState("");
  const [syncConflict, setSyncConflict] = useState(null);
  const syncConflictRef = useRef(null);
  const dataRef = useRef(data);
  const initialCloudLoadRef = useRef(false);
  const lastWrittenDataRef = useRef(null);
  const cloudRevisionRef = useRef(null);
  const saveQueueRef = useRef(Promise.resolve());

  const updateSyncConflict = useCallback((conflict) => {
    syncConflictRef.current = conflict;
    setSyncConflict(conflict);
  }, []);

  const updateLocalData = useCallback((updater) => {
    setData((prev) => {
      const next = typeof updater === "function" ? updater(prev) : updater;
      const stamped = {
        ...next,
        profile: {
          ...next.profile,
          email: user.email || "",
          emailVerified: Boolean(user.emailVerified),
        },
        lastUpdated: Math.max(Date.now(), Number(prev.lastUpdated || 0) + 1),
      };
      dataRef.current = stamped;
      return stamped;
    });
  }, [user.email, user.emailVerified]);

  useEffect(() => {
    dataRef.current = data;
    if (dataReady && legacyImportStatus !== "available" && legacyImportStatus !== "checking") {
      localStorage.setItem(storageKey, JSON.stringify(data));
    }
    document.title = "Hanakasu Mantri";
  }, [data, dataReady, legacyImportStatus, storageKey]);

  const [activeTab, setActiveTab] = useState(() =>
    startWithTransactionShortcut ? "transactions" : getTabFromHash(),
  );
  const [selectedMonth, setSelectedMonth] = useState(getCurrentMonthKey());
  const [modalOpen, setModalOpen] = useState(() => startWithTransactionShortcut);
  const [quickEntrySaved, setQuickEntrySaved] = useState(false);
  const [editingTx, setEditingTx] = useState(null);
  const [lastDeletedTx, setLastDeletedTx] = useState(null);
  const [toastAlert, setToastAlert] = useState(null);
  const undoTimerRef = useRef(null);
  const toastTimerRef = useRef(null);

  const [unlocked, setUnlocked] = useState(
    () => !data.settings?.pinCode || hasRecentAppActivity(user.uid),
  );
  const [pinInput, setPinInput] = useState("");
  const [biometricError, setBiometricError] = useState("");
  const [biometricBusy, setBiometricBusy] = useState(false);
  const biometricPromptedRef = useRef(false);

  const markAppUnlocked = useCallback(() => {
    if (data.settings.pinCode) {
      localStorage.setItem(
        getAppActivityStorageKey(user.uid),
        String(Date.now()),
      );
    }
    setUnlocked(true);
  }, [data.settings.pinCode, user.uid]);

  const handleBiometricUnlock = useCallback(async () => {
    setBiometricError("");
    setBiometricBusy(true);
    try {
      const authenticated = await authenticateWithBiometric(
        data.settings.biometricCredentialId,
      );
      if (authenticated) {
        markAppUnlocked();
      } else {
        setBiometricError("Biometric verification did not match this device.");
      }
    } catch (error) {
      setBiometricError(error.message || "Biometric verification failed.");
    } finally {
      setBiometricBusy(false);
    }
  }, [data.settings.biometricCredentialId, markAppUnlocked]);

  useEffect(() => {
    if (unlocked) {
      biometricPromptedRef.current = false;
      return;
    }
    if (
      !data.settings?.pinCode ||
      !data.settings?.biometricEnabled ||
      !data.settings?.biometricCredentialId ||
      biometricPromptedRef.current
    ) return;
    biometricPromptedRef.current = true;
    void handleBiometricUnlock();
  }, [
    data.settings?.biometricCredentialId,
    data.settings?.biometricEnabled,
    data.settings?.pinCode,
    handleBiometricUnlock,
    unlocked,
  ]);

  useEffect(() => {
    if (!dataReady || !data.settings?.pinCode || !unlocked) return undefined;

    const activityKey = getAppActivityStorageKey(user.uid);
    let lastSavedActivity = Date.now();
    localStorage.setItem(activityKey, String(lastSavedActivity));
    const recordActivity = () => {
      if (document.visibilityState !== "visible") return;
      const now = Date.now();
      const lastActivity = Number(localStorage.getItem(activityKey));
      if (
        Number.isFinite(lastActivity) &&
        lastActivity > 0 &&
        now - lastActivity >= APP_UNLOCK_IDLE_TIMEOUT_MS
      ) {
        localStorage.removeItem(activityKey);
        setUnlocked(false);
        setPinInput("");
        return;
      }
      if (now - lastSavedActivity >= 30_000 || lastSavedActivity <= 0) {
        localStorage.setItem(activityKey, String(now));
        lastSavedActivity = now;
      }
    };
    const checkIdleTimeout = () => {
      const lastActivity = Number(localStorage.getItem(activityKey));
      if (
        !Number.isFinite(lastActivity) ||
        lastActivity <= 0 ||
        Date.now() - lastActivity >= APP_UNLOCK_IDLE_TIMEOUT_MS
      ) {
        localStorage.removeItem(activityKey);
        setUnlocked(false);
        setPinInput("");
      }
    };
    const handleVisibilityChange = () => {
      if (document.visibilityState === "visible") {
        checkIdleTimeout();
        if (unlocked) recordActivity();
      }
    };

    recordActivity();
    const idleTimer = window.setInterval(checkIdleTimeout, 30_000);
    window.addEventListener("pointerdown", recordActivity, { passive: true });
    window.addEventListener("keydown", recordActivity);
    window.addEventListener("touchstart", recordActivity, { passive: true });
    document.addEventListener("visibilitychange", handleVisibilityChange);
    return () => {
      window.clearInterval(idleTimer);
      window.removeEventListener("pointerdown", recordActivity);
      window.removeEventListener("keydown", recordActivity);
      window.removeEventListener("touchstart", recordActivity);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }, [data.settings?.pinCode, dataReady, unlocked, user.uid]);

  const navigateToTab = useCallback((tab) => {
    if (!APP_TABS.has(tab) || tab === activeTab) return;
    const url = new URL(window.location.href);
    url.hash = tab;
    window.history.pushState({ tab }, "", url);
    setActiveTab(tab);
  }, [activeTab]);

  const addModalHistoryEntry = () => {
    if (window.history.state?.transactionModal) return;
    window.history.pushState(
      { ...(window.history.state || {}), transactionModal: true },
      "",
      window.location.href,
    );
  };

  const openTransactionModal = (transaction = null) => {
    setEditingTx(transaction);
    setModalOpen(true);
    addModalHistoryEntry();
  };

  const closeTransactionModal = () => {
    if (window.history.state?.transactionModal) {
      window.history.back();
      return;
    }
    setModalOpen(false);
    setEditingTx(null);
  };

  useEffect(() => {
    const handlePopState = () => {
      if (window.history.state?.transactionModal) {
        setModalOpen(true);
      } else {
        setActiveTab(getTabFromHash());
        setModalOpen(false);
        setEditingTx(null);
      }
    };
    window.addEventListener("popstate", handlePopState);
    return () => window.removeEventListener("popstate", handlePopState);
  }, []);

  const theme = data.settings?.theme || "dark";

  const showConfirmation = (message) => {
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    setToastAlert(message);
    toastTimerRef.current = window.setTimeout(() => {
      setToastAlert(null);
      toastTimerRef.current = null;
    }, 2600);
  };

  const finState = useMemo(
    () => computeFinancialState(data, selectedMonth),
    [data, selectedMonth],
  );

  const saveSnapshot = useCallback((snapshot, force = false, resolveConflict = false) => {
    const save = async () => {
      if (syncConflictRef.current && !resolveConflict) return false;
      const canonicalSnapshot = normalizeAppData(snapshot, user);
      const serialized = serializeSyncData(canonicalSnapshot);
      if (!force && serialized === lastWrittenDataRef.current) return true;

      setSyncStatus("syncing");
      setSyncError("");
      try {
        const expectedRevision = cloudRevisionRef.current;
        const nextRevision = await saveUserData(
          user.uid,
          canonicalSnapshot,
          expectedRevision,
        );
        if (
          cloudRevisionRef.current === expectedRevision ||
          cloudRevisionRef.current === nextRevision
        ) {
          cloudRevisionRef.current = nextRevision;
          lastWrittenDataRef.current = serialized;
          updateSyncConflict(null);
          setSyncStatus("synced");
        }
        return true;
      } catch (error) {
        if (error?.code === "sync-conflict") {
          cloudRevisionRef.current = error.remoteRevision || null;
          updateSyncConflict({
            data: error.remoteData
              ? normalizeAppData(error.remoteData, user)
              : null,
          });
          setSyncStatus("conflict");
          setSyncError(error.message);
          return false;
        }
        setSyncStatus("error");
        setSyncError(getSyncErrorMessage(error));
        return false;
      }
    };

    const queuedSave = saveQueueRef.current.then(save, save);
    saveQueueRef.current = queuedSave.then(
      () => undefined,
      () => undefined,
    );
    return queuedSave;
  }, [updateSyncConflict, user]);

  useEffect(() => {
    initialCloudLoadRef.current = false;
    const unsubscribe = subscribeToUserData(
      user.uid,
      (remoteValue) => {
        const remoteData = remoteValue ? normalizeAppData(remoteValue, user) : null;
        const remoteRevision = remoteValue?.syncRevision || null;
        const remoteEmailChanged =
          remoteValue &&
          (remoteValue.profile?.email !== (user.email || "") ||
            remoteValue.profile?.emailVerified !== Boolean(user.emailVerified));
        const remoteNeedsCanonicalSave =
          remoteValue &&
          (hasLegacyFinancialPresets(remoteValue) ||
            (!remoteValue.emergencyReserve && !Array.isArray(remoteValue.emergencyReserves)) ||
            serializeSyncData(remoteData.transactions) !==
              serializeSyncData(remoteValue.transactions) ||
            remoteEmailChanged);
        const localData = dataRef.current;

        if (!initialCloudLoadRef.current) {
          initialCloudLoadRef.current = true;
          if (remoteData) {
            cloudRevisionRef.current = remoteRevision;
            if (remoteData.settings?.pinCode && !localData.settings?.pinCode) {
              setUnlocked(hasRecentAppActivity(user.uid));
            }
            setDataReady(true);
            const claimedBy = localStorage.getItem(LEGACY_OWNER_UID_KEY);
            const hasLegacyData = Boolean(localStorage.getItem(STORAGE_KEY));
            setLegacyImportStatus(
              getLegacyImportStatus(user.uid, hasLegacyData, claimedBy),
            );
            const localSerialized = serializeSyncData(localData);
            const remoteSerialized = serializeSyncData(remoteData);
            if (
              hasUnresolvedDataConflict(localData, remoteData, null)
            ) {
              updateSyncConflict({ data: remoteData });
              setSyncStatus("conflict");
              setSyncError(
                "This device and the cloud both have changes. Choose which copy to keep.",
              );
              return;
            }
            lastWrittenDataRef.current = remoteSerialized;
            if (remoteSerialized !== localSerialized) {
              dataRef.current = remoteData;
              setData(remoteData);
            }
            setSyncStatus("synced");
            if (remoteEmailChanged || remoteNeedsCanonicalSave) {
              void saveSnapshot(remoteData, true);
            }
            return;
          }

          cloudRevisionRef.current = null;
          if (Number(localData.lastUpdated) > 0) {
            setDataReady(true);
            setLegacyImportStatus("hidden");
            void saveSnapshot(localData);
            return;
          }

          const claimedBy = localStorage.getItem(LEGACY_OWNER_UID_KEY);
          const hasLegacyData = Boolean(localStorage.getItem(STORAGE_KEY));
          setLegacyImportStatus(
            getLegacyImportStatus(user.uid, hasLegacyData, claimedBy),
          );
          setDataReady(true);
          const seededData = {
            ...localData,
            lastUpdated: Date.now(),
          };
          dataRef.current = seededData;
          setData(seededData);
          return;
        }

        if (!remoteData) {
          updateSyncConflict({ data: null });
          setSyncStatus("conflict");
          setSyncError(
            "The cloud copy is no longer available. Keep this device's data to restore it.",
          );
          return;
        }

        const localSerialized = serializeSyncData(dataRef.current);
        const remoteSerialized = serializeSyncData(remoteData);
        if (remoteSerialized === lastWrittenDataRef.current) {
          cloudRevisionRef.current = remoteRevision;
          if (remoteEmailChanged || remoteNeedsCanonicalSave) {
            void saveSnapshot(remoteData, true);
          }
          return;
        }
        if (
          hasUnresolvedDataConflict(
            dataRef.current,
            remoteData,
            lastWrittenDataRef.current,
          )
        ) {
          cloudRevisionRef.current = remoteRevision;
          updateSyncConflict({ data: remoteData });
          setSyncStatus("conflict");
          setSyncError(
            "This device and the cloud both have changes. Choose which copy to keep.",
          );
          return;
        }

        cloudRevisionRef.current = remoteRevision;
        if (remoteSerialized !== localSerialized || remoteNeedsCanonicalSave) {
          if (
            remoteData.settings?.pinCode &&
            !dataRef.current.settings?.pinCode
          ) {
            setUnlocked(hasRecentAppActivity(user.uid));
          }
          lastWrittenDataRef.current = remoteSerialized;
          dataRef.current = remoteData;
          setData(remoteData);
          setSyncStatus("synced");
          if (remoteEmailChanged || remoteNeedsCanonicalSave) {
            void saveSnapshot(remoteData, true);
          }
        }
      },
      (error) => {
        initialCloudLoadRef.current = true;
        setDataReady(true);
        const claimedBy = localStorage.getItem(LEGACY_OWNER_UID_KEY);
        const hasLegacyData = Boolean(localStorage.getItem(STORAGE_KEY));
        setLegacyImportStatus(
          getLegacyImportStatus(user.uid, hasLegacyData, claimedBy),
        );
        setSyncStatus("error");
        setSyncError(getSyncErrorMessage(error, "load"));
      },
    );

    return unsubscribe;
  }, [user, storageKey, saveSnapshot, updateSyncConflict]);

  useEffect(() => {
    if (
      !initialCloudLoadRef.current ||
      syncStatus === "conflict" ||
      legacyImportStatus === "available" ||
      legacyImportStatus === "checking"
    ) return;
    const serialized = serializeSyncData(data);
    if (serialized === lastWrittenDataRef.current) return;
    const timer = window.setTimeout(() => {
      void saveSnapshot(data);
    }, 900);
    return () => window.clearTimeout(timer);
  }, [data, legacyImportStatus, saveSnapshot, syncStatus]);

  const dispatchAlert = useCallback(async (message, badge = "PRIVATE LEDGER DISPATCH") => {
    const contact = data.profile?.email || "No profile email";
    const delivery = await triggerWorkableAlert({
      subject: `Hanakasu Mantri — ${badge}`,
      message,
      profile: data.profile,
      theme,
      badge,
    });
    const newLog = {
      id: "log_" + Date.now(),
      channel: `${delivery.accepted ? "Email service accepted" : "Email request failed"} → ${contact}`,
      message: delivery.accepted
        ? message
        : `${message} ${delivery.error}`,
      time: new Date().toLocaleTimeString("en-IN", {
        hour: "2-digit",
        minute: "2-digit",
      }),
    };
    updateLocalData((prev) => ({
      ...prev,
      alertLogs: [newLog, ...(prev.alertLogs || [])],
    }));
    setToastAlert(
      delivery.accepted
        ? `Email service accepted the request for ${contact}.`
        : `Email request failed: ${delivery.error}`,
    );
    setTimeout(() => setToastAlert(null), 4500);
  }, [data.profile, theme, updateLocalData]);

  useEffect(() => {
    if (!data.profile?.email || !data.profile?.emailVerified) return;
    const currentMonthKey = getCurrentMonthKey();
    if (data.settings?.lastCcReminderMonth === currentMonthKey) return;

    const dueCardToday = finState.ccAlerts.find((cc) => cc.isDueToday);
    if (dueCardToday) {
      const reminderTimer = window.setTimeout(() => {
        updateLocalData((prev) => ({
          ...prev,
          settings: { ...prev.settings, lastCcReminderMonth: currentMonthKey },
        }));
        dispatchAlert(
          `Monthly Credit Card Due Date Reminder: Today (Day ${dueCardToday.recurringDay}) is the scheduled payment due date for ${dueCardToday.name}. Current outstanding due: ${formatINR(dueCardToday.used, false, true)}.`,
          "MONTHLY CREDIT CARD REMINDER",
        );
      }, 0);
      return () => window.clearTimeout(reminderTimer);
    }
  }, [
    finState.ccAlerts,
    data.profile?.email,
    data.profile?.emailVerified,
    data.settings?.lastCcReminderMonth,
    dispatchAlert,
    updateLocalData,
  ]);

  // Automatic Execution of Fixed Autopay Rules (SIP / EMI / Insurance / Subscription) When Due Date Arrives
  useEffect(() => {
    if (
      !initialCloudLoadRef.current ||
      !dataReady ||
      syncStatus === "syncing" ||
      syncStatus === "error" ||
      syncStatus === "conflict"
    ) return;
    const todayISO = getTodayISO();
    const dueRules = (data.autopayRules || []).filter(
      (r) =>
        Number.isFinite(Number(r.amount)) &&
        Number(r.amount) > 0 &&
        r.deductDate &&
        r.deductDate <= todayISO,
    );

    if (dueRules.length === 0) return;

    dueRules.forEach((rule) => {
      const isSip = rule.category === "SIP";
      if (
        isSip &&
        !data.investments.some(
          (investment) =>
            investment.id === rule.linkedInvestmentId &&
            !investment.isArchived,
        )
      ) {
        return;
      }
      const nextDateISO = getNextAutopayDateISO(rule, rule.deductDate);
      const validAccId = data.accounts.some(
        (account) =>
          account.id === rule.accountId &&
          account.type !== "credit" &&
          !account.isArchived,
      )
        ? rule.accountId
        : "";
      if (!validAccId) return;

      const autoTx = {
        id:
          "tx_auto_" +
          Date.now() +
          "_" +
          Math.random().toString(36).slice(2, 6),
        type: isSip ? "investment_contrib" : "expense",
        amount: Number(rule.amount),
        date: rule.deductDate,
        time: "09:00 am",
        accountId: validAccId,
        categoryId: isSip ? "investment" : "cat_bills",
        subcategory: rule.category,
        ...(isSip ? { linkedInvestmentId: rule.linkedInvestmentId } : {}),
        paymentMethod: "Scheduled ledger",
        description: `Scheduled ledger entry: ${rule.title}`,
        createdAt: Date.now(),
      };

      updateLocalData((prev) =>
        applyLinkedContributionChange(
          {
            ...prev,
            transactions: [autoTx, ...prev.transactions],
            autopayRules: prev.autopayRules.map((r) =>
              r.id === rule.id ? { ...r, deductDate: nextDateISO } : r,
            ),
          },
          null,
          autoTx,
        ),
      );

      dispatchAlert(
        `A scheduled ledger entry for ${formatINR(rule.amount)} was recorded for ${rule.title} (${rule.frequency}). Next reminder date: ${formatDateDisplay(nextDateISO)}.`,
        "AUTOPAY LEDGER REMINDER",
      );
    });
  }, [
    data.autopayRules,
    data.accounts,
    data.investments,
    dataReady,
    syncStatus,
    dispatchAlert,
    updateLocalData,
  ]);

  const handleSaveTransaction = (txObj) => {
    const timestamp = Date.now();
    const transaction = {
      ...txObj,
      id: txObj.id || `tx_${timestamp}`,
      createdAt: txObj.createdAt || timestamp,
    };
    updateLocalData((prev) => {
      const previousTransaction = prev.transactions.find((t) => t.id === transaction.id);
      const updated = previousTransaction
        ? prev.transactions.map((t) => (t.id === transaction.id ? transaction : t))
        : [transaction, ...prev.transactions];
      const updatedReserves = adjustEmergencyReserves(
        prev.emergencyReserves || [],
        previousTransaction,
        transaction,
      );
      return applyLinkedContributionChange({
        ...prev,
        transactions: updated,
        emergencyReserves: updatedReserves,
        emergencyReserve: updatedReserves[0] || prev.emergencyReserve,
      }, previousTransaction, transaction);
    });
    showConfirmation(
      txObj.id
        ? "Transaction updated."
        : transaction.type === "transfer"
          ? "Transfer saved."
          : "Transaction saved.",
    );

    const targetAcc = finState.computedAccounts.find(
      (a) => a.id === transaction.accountId,
    );
    if (targetAcc?.type === "credit" && transaction.type === "expense") {
      const newUsed = getCreditCardBalanceAfterTransactionChange(
        targetAcc.currentBalance,
        data.transactions.find((t) => t.id === transaction.id),
        transaction,
        targetAcc.id,
      );
      const oldUsed = getCreditCardBalanceAfterTransactionChange(
        targetAcc.currentBalance,
        data.transactions.find((t) => t.id === transaction.id),
        null,
        targetAcc.id,
      );
      const threshold =
        ((Number(targetAcc.creditLimit) || 0) *
          (Number(targetAcc.alertThresholdPct) || 0)) /
        100;
      if (threshold > 0 && oldUsed < threshold && newUsed >= threshold) {
        dispatchAlert(
          `${targetAcc.name} outstanding balance has reached ${formatINR(newUsed)}, crossing your ${targetAcc.alertThresholdPct}% utilization threshold of ${formatINR(threshold)}.`,
          "CREDIT UTILIZATION GUARD",
        );
      }
    }

    const spendLimit = Number(data.settings?.monthlySpendLimit) || 0;
    if (
      spendLimit > 0 &&
      transaction.type === "expense" &&
      transaction.date?.startsWith(selectedMonth)
    ) {
      const previousTransaction = data.transactions.find(
        (candidate) => candidate.id === transaction.id,
      );
      const previousMonthlyExpense = getMonthlyExpenseAfterTransactionChange(
        finState.monthlyExpense,
        previousTransaction,
        null,
        selectedMonth,
      );
      const newMonthlyExpense = getMonthlyExpenseAfterTransactionChange(
        finState.monthlyExpense,
        previousTransaction,
        transaction,
        selectedMonth,
      );
      if (previousMonthlyExpense <= spendLimit && newMonthlyExpense > spendLimit) {
        dispatchAlert(
          `Over-Budget Alert: Your monthly expenses (${formatINR(newMonthlyExpense)}) have crossed your configured monthly limit of ${formatINR(spendLimit)}.`,
          "BUDGET LIMIT EXCEEDED",
        );
      }
    }

    setEditingTx(null);
  };

  const handleDeleteTransaction = (id) => {
    const target = data.transactions.find((t) => t.id === id);
    if (!target) return;
    setLastDeletedTx(target);
    updateLocalData((prev) => {
      const reserves = adjustEmergencyReserves(
        prev.emergencyReserves || [],
        target,
        null,
      );
      return applyLinkedContributionChange({
        ...prev,
        transactions: prev.transactions.filter((t) => t.id !== id),
        ...(target.isEmergencyReserveContribution || target.isEmergencyReserveWithdrawal
          ? { emergencyReserves: reserves, emergencyReserve: reserves[0] || prev.emergencyReserve }
          : {}),
      }, target, null);
    });

    if (undoTimerRef.current) clearTimeout(undoTimerRef.current);
    undoTimerRef.current = setTimeout(() => {
      setLastDeletedTx(null);
    }, 5000);
  };

  const handleUndoDelete = () => {
    if (!lastDeletedTx) return;
    if (undoTimerRef.current) clearTimeout(undoTimerRef.current);
    updateLocalData((prev) => {
      const reserves = adjustEmergencyReserves(
        prev.emergencyReserves || [],
        null,
        lastDeletedTx,
      );
      return applyLinkedContributionChange({
        ...prev,
        transactions: [lastDeletedTx, ...prev.transactions],
        ...(lastDeletedTx.isEmergencyReserveContribution || lastDeletedTx.isEmergencyReserveWithdrawal
          ? { emergencyReserves: reserves, emergencyReserve: reserves[0] || prev.emergencyReserve }
          : {}),
      }, null, lastDeletedTx);
    });
    setLastDeletedTx(null);
  };

  const handlePayCreditCard = (ccAccount) => {
    const dueAmount = Math.max(0, Number(ccAccount.used) || 0);
    if (dueAmount <= 0) return;
    const sourceAccount = finState.computedAccounts.find(
      (account) => account.id === ccAccount.paymentSourceAccountId && account.type === "bank",
    );
    if (!sourceAccount) {
      alert(`Choose a bank account for paying ${ccAccount.name}'s bill first.`);
      return;
    }
    if (sourceAccount.currentBalance < dueAmount) {
      alert(
        `Insufficient balance in ${sourceAccount.name}. Available: ${formatINR(sourceAccount.currentBalance)}; bill: ${formatINR(dueAmount)}.`,
      );
      return;
    }

    const paymentTx = {
      id: "tx_ccbill_" + Date.now(),
      type: "cc_bill_payment",
      amount: dueAmount,
      date: getTodayISO(),
      time: new Date().toLocaleTimeString("en-IN", {
        hour: "2-digit",
        minute: "2-digit",
        hour12: true,
      }),
      accountId: sourceAccount.id,
      toAccountId: ccAccount.id,
      categoryId: "cat_bills",
      subcategory: "Credit Card Bill",
      paymentMethod: "Net Banking",
      description: `Paid ${ccAccount.name} bill from ${sourceAccount.name}`,
      createdAt: Date.now(),
    };

    updateLocalData((prev) => ({
      ...prev,
      transactions: [paymentTx, ...prev.transactions],
    }));

    dispatchAlert(
      `A credit-card payment of ${formatINR(dueAmount, false, true)} was recorded from ${sourceAccount.name}.`,
      "CREDIT CARD SETTLEMENT",
    );
  };

  const handleAlterBalance = (accId, newActualBalance, currentCalculated) => {
    const diff = Number((newActualBalance - currentCalculated).toFixed(2));
    if (diff === 0) return;
    updateLocalData((prev) => ({
      ...prev,
      accounts: prev.accounts.map((a) =>
        a.id === accId
          ? {
              ...a,
              openingBalance: Number(
                ((Number(a.openingBalance) || 0) + diff).toFixed(2),
              ),
            }
          : a,
      ),
    }));
  };

  const handleUpdateEmergencyReserve = (reserve) => {
    const amount = Number(reserve.amount);
    const isCustomSource = reserve.sourceAccountId === "custom_reserve";
    const customSourceName = reserve.customSourceName?.trim() || "";
    if (
      !reserve.name?.trim() ||
      !Number.isFinite(amount) ||
      amount < 0 ||
      (isCustomSource && !customSourceName)
    ) {
      alert("Enter a reserve name, valid amount, and custom location when selected.");
      return false;
    }

    const sourceBalance = isCustomSource
      ? null
      : reserve.sourceAccountId === "liquid_mf"
        ? finState.liquidMfGrossBalance
        : finState.computedAccounts.find(
            (account) =>
              account.id === reserve.sourceAccountId && account.type === "bank",
          )?.grossBalance;
    const otherReservedInSource = (finState.emergencyReserves || [])
      .filter((item) =>
        !isCustomSource &&
        item.id !== reserve.id && item.sourceAccountId === reserve.sourceAccountId,
      )
      .reduce((sum, item) => sum + Number(item.amount || 0), 0);
    if (
      !isCustomSource &&
      (sourceBalance === undefined || amount + otherReservedInSource > sourceBalance)
    ) {
      alert("The reserve cannot exceed the balance in its selected source.");
      return false;
    }

    updateLocalData((prev) => {
      const nextReserve = {
        id: reserve.id || `reserve_${Date.now()}`,
        name: reserve.name.trim(),
        sourceAccountId: reserve.sourceAccountId,
        customSourceName: isCustomSource ? customSourceName : "",
        amount,
      };
      const reserves = (prev.emergencyReserves || []).some((item) => item.id === nextReserve.id)
        ? prev.emergencyReserves.map((item) => item.id === nextReserve.id ? nextReserve : item)
        : [...(prev.emergencyReserves || []), nextReserve];
      return { ...prev, emergencyReserves: reserves, emergencyReserve: reserves[0] };
    });
    showConfirmation(reserve.id ? "Reserve settings saved." : "Reserve created.");
    return true;
  };

  const handleWithdrawEmergencyReserve = (reserveId, amount, targetAccountId) => {
    const withdrawal = Number(amount);
    const reserve = (data.emergencyReserves || []).find((item) => item.id === reserveId);
    const availableReserve = finState.emergencyReserves?.find((item) => item.id === reserveId);
    const targetAccount = finState.computedAccounts.find(
      (account) => account.id === targetAccountId && account.type === "bank",
    );
    if (
      !reserve ||
      !Number.isFinite(withdrawal) ||
      withdrawal <= 0 ||
      withdrawal > (availableReserve?.balance || 0) ||
      !targetAccount
    ) {
      alert("Enter a valid withdrawal amount and destination bank account.");
      return false;
    }

    const sourceAccountId = reserve.sourceAccountId;
    const transaction =
      sourceAccountId === targetAccountId
        ? null
        : {
            id: `tx_reserve_${Date.now()}`,
            type: "transfer",
            amount: withdrawal,
            isEmergencyReserveWithdrawal: true,
            emergencyReserveId: reserveId,
            emergencyReserveSourceName:
              sourceAccountId === "custom_reserve"
                ? reserve.customSourceName || ""
                : "",
            date: getTodayISO(),
            time: new Date().toLocaleTimeString("en-IN", {
              hour: "2-digit",
              minute: "2-digit",
              hour12: true,
            }),
            accountId: sourceAccountId,
            toAccountId: targetAccountId,
            categoryId: "cat_other",
            subcategory: `${reserve.name} Withdrawal`,
            paymentMethod: "Net Banking",
            description: `Released ${reserve.name} to ${targetAccount.name}`,
            createdAt: Date.now(),
          };

    updateLocalData((prev) => {
      const reserves = (prev.emergencyReserves || []).map((item) =>
        item.id === reserveId
          ? { ...item, amount: Number(Math.max(0, Number(item.amount) - withdrawal).toFixed(2)) }
          : item,
      );
      return {
        ...prev,
        emergencyReserves: reserves,
        emergencyReserve: reserves[0] || prev.emergencyReserve,
        transactions: transaction ? [transaction, ...prev.transactions] : prev.transactions,
      };
    });
    showConfirmation(`${reserve.name} withdrawn.`);
    return true;
  };

  const handleTogglePinHome = (accId) => {
    updateLocalData((prev) => {
      const target = prev.accounts.find((a) => a.id === accId);
      const currentlyPinned = prev.accounts.filter(
        (a) => a.pinnedOnHome,
      ).length;
      if (!target.pinnedOnHome && currentlyPinned >= 4) {
        alert("4 accounts are already pinned to Home. Unpin one first.");
        return prev;
      }
      return {
        ...prev,
        accounts: prev.accounts.map((a) =>
          a.id === accId ? { ...a, pinnedOnHome: !a.pinnedOnHome } : a,
        ),
      };
    });
  };

  const getAccountArchiveBlockReason = (accountId) => {
    const account = data.accounts.find((item) => item.id === accountId);
    const currentAccount = finState.computedAccounts.find((item) => item.id === accountId);
    if (!account || !currentAccount) return "Account is not active.";
    if (
      account.type !== "credit" &&
      finState.computedAccounts.filter((item) => item.isLiquid).length <= 1
    ) {
      return "Keep at least one active cash or bank account.";
    }
    if (Math.abs(Number(currentAccount.currentBalance) || 0) >= 0.01) {
      return "Transfer or settle this account to a zero balance first.";
    }
    if (data.settings.primaryAccountId === accountId) {
      return "Choose another primary account first.";
    }
    if (data.emergencyReserve?.sourceAccountId === accountId) {
      return "Change the emergency reserve source first.";
    }
    if ((data.autopayRules || []).some((rule) => rule.accountId === accountId)) {
      return "Update or remove autopay rules using this account first.";
    }
    if ((data.accounts || []).some(
      (item) =>
        item.type === "credit" &&
        !item.isArchived &&
        item.paymentSourceAccountId === accountId,
    )) {
      return "Change the payment account for linked credit cards first.";
    }
    return "";
  };

  const handleArchiveAccount = (accountId) => {
    const reason = getAccountArchiveBlockReason(accountId);
    if (reason) {
      alert(reason);
      return false;
    }
    const account = data.accounts.find((item) => item.id === accountId);
    if (!window.confirm(
      `Archive ${account.name}? Its ledger history will remain, but it will no longer affect current balances.`,
    )) {
      return false;
    }
    updateLocalData((prev) => ({
      ...prev,
      accounts: prev.accounts.map((item) =>
        item.id === accountId ? { ...item, isArchived: true } : item,
      ),
    }));
    showConfirmation("Account archived; its ledger history was kept.");
    return true;
  };

  const handleRestoreAccount = (accountId) => {
    updateLocalData((prev) => ({
      ...prev,
      accounts: prev.accounts.map((item) =>
        item.id === accountId ? { ...item, isArchived: false } : item,
      ),
    }));
    showConfirmation("Account restored to current balances.");
  };

  const handleDeleteArchivedAccount = (accountId) => {
    const account = data.accounts.find((item) => item.id === accountId);
    if (!account?.isArchived) {
      alert("Only archived accounts can be permanently deleted.");
      return;
    }
    if (
      data.settings.primaryAccountId === accountId ||
      data.emergencyReserve?.sourceAccountId === accountId ||
      (data.autopayRules || []).some((rule) => rule.accountId === accountId) ||
      (data.accounts || []).some(
        (item) =>
          item.type === "credit" &&
          !item.isArchived &&
          item.paymentSourceAccountId === accountId,
      )
    ) {
      alert("Update the account's primary, reserve, Autopay, or card-payment links before deleting it.");
      return;
    }
    if (!window.confirm(
      `Permanently delete ${account.name}? Ledger transactions will remain, but this account label cannot be restored.`,
    )) return;
    updateLocalData((prev) => ({
      ...prev,
      accounts: prev.accounts.filter((item) => item.id !== accountId),
    }));
    showConfirmation("Archived account deleted. Its ledger transactions were retained.");
  };

  const handleExecuteAutopay = (rule) => {
    if (!rule.amount || rule.amount <= 0) {
      alert("Click the pencil icon to set an amount greater than ₹0 first.");
      return;
    }
    const isSip = rule.category === "SIP";
    if (
      isSip &&
      !data.investments.some(
        (investment) =>
          investment.id === rule.linkedInvestmentId &&
          !investment.isArchived,
      )
    ) {
      alert("This SIP needs an active linked holding in Wealth before it can be recorded.");
      return;
    }
    const nextDateISO = getNextAutopayDateISO(rule, getTodayISO());

    const validAccId = data.accounts.some(
      (account) =>
        account.id === rule.accountId &&
        account.type !== "credit" &&
        !account.isArchived,
    )
      ? rule.accountId
      : "";
    if (!validAccId) {
      alert(
        "This rule's funding account is unavailable. Edit the rule and choose an active account before recording it.",
      );
      return;
    }

    const newTx = {
      id: "tx_auto_" + Date.now(),
      type: isSip ? "investment_contrib" : "expense",
      amount: rule.amount,
      date: getTodayISO(),
      time: "09:00 am",
      accountId: validAccId,
      categoryId: isSip ? "investment" : "cat_bills",
      subcategory: rule.category,
      ...(isSip ? { linkedInvestmentId: rule.linkedInvestmentId } : {}),
      paymentMethod: "Manual ledger entry",
      description: `Scheduled ledger entry: ${rule.title}`,
      createdAt: Date.now(),
    };

    updateLocalData((prev) =>
      applyLinkedContributionChange(
        {
          ...prev,
          transactions: [newTx, ...prev.transactions],
          autopayRules: prev.autopayRules.map((r) =>
            r.id === rule.id ? { ...r, deductDate: nextDateISO } : r,
          ),
        },
        null,
        newTx,
      ),
    );

    dispatchAlert(
      `A scheduled ledger entry for ${formatINR(rule.amount)} was recorded for ${rule.title} (${rule.frequency}). Next reminder date: ${formatDateDisplay(nextDateISO)}.`,
      "AUTOPAY LEDGER REMINDER",
    );
  };

  const totalActiveAlerts =
    finState.ccAlerts.filter((c) => c.isExceeded).length +
    (finState.isOverBudgetLimit ? 1 : 0) +
    (data.manualAlerts || []).length;

  const openQuickAdd = () => {
    openTransactionModal();
  };

  const handleAddCategory = (category) => {
    const name = category.name?.trim();
    const subcategories = (category.subcategories || []).map((item) => item.trim());
    const duplicateName = data.categories.some(
      (item) => item.type === category.type && item.name.toLowerCase() === name?.toLowerCase(),
    );
    const duplicateSubcategory = new Set(subcategories.map((item) => item.toLowerCase())).size !== subcategories.length;
    if (!name || !["income", "expense"].includes(category.type) || duplicateName || duplicateSubcategory) {
      alert("Enter a unique category name and valid, non-duplicate subcategories.");
      return false;
    }
    updateLocalData((prev) => ({
      ...prev,
      categories: [...prev.categories, { ...category, name, subcategories }],
    }));
    showConfirmation("Category created.");
    return true;
  };

  const handleUpdateCategory = (categoryId, changes, subcategoryRenames = {}) => {
    const category = data.categories.find((item) => item.id === categoryId);
    if (!category) {
      alert("This category is no longer available.");
      return false;
    }
    const name = changes.name?.trim();
    const subcategories = (changes.subcategories || []).map((item) => item.trim());
    const duplicateName = data.categories.some(
      (item) =>
        item.id !== categoryId &&
        item.type === category.type &&
        item.name.toLowerCase() === name?.toLowerCase(),
    );
    const duplicateSubcategory = new Set(subcategories.map((item) => item.toLowerCase())).size !== subcategories.length;
    if (!name || duplicateName || duplicateSubcategory) {
      alert("Enter a unique category name and valid, non-duplicate subcategories.");
      return false;
    }
    updateLocalData((prev) => ({
      ...prev,
      categories: prev.categories.map((item) =>
        item.id === categoryId ? { ...item, ...changes, name, subcategories } : item,
      ),
      transactions: prev.transactions.map((transaction) => {
        const hasRename = Object.prototype.hasOwnProperty.call(
          subcategoryRenames,
          transaction.subcategory,
        );
        return transaction.categoryId === categoryId && hasRename
          ? { ...transaction, subcategory: subcategoryRenames[transaction.subcategory] }
          : transaction;
      }),
    }));
    showConfirmation("Category updated.");
    return true;
  };

  const addSubcategory = (categoryId, subcategory) => {
    const category = data.categories.find((item) => item.id === categoryId);
    const name = subcategory.trim();
    if (!category || !name) return;
    if ((category.subcategories || []).some((item) => item.toLowerCase() === name.toLowerCase())) {
      alert("That subcategory already exists.");
      return;
    }
    updateLocalData((prev) => ({
      ...prev,
      categories: prev.categories.map((item) =>
        item.id === categoryId
          ? { ...item, subcategories: [...(item.subcategories || []), name] }
          : item,
      ),
    }));
  };

  // Legacy import/start-fresh handlers removed — auto-import handles it now

  // Issue 1: Auto-import legacy data instead of showing the prompt
  useEffect(() => {
    if (legacyImportStatus === "available") {
      // Automatically import old data without asking
      const legacyJson = localStorage.getItem(STORAGE_KEY);
      if (legacyJson) {
        try {
          const importedData = normalizeAppData(JSON.parse(legacyJson), user);
          localStorage.setItem(LEGACY_OWNER_UID_KEY, user.uid);
          updateLocalData(importedData);
        } catch {
          // If import fails, just continue with fresh data
        }
      }
      setLegacyImportStatus("hidden");
    } else if (legacyImportStatus === "claimed") {
      // For claimed status, just start fresh silently
      try {
        localStorage.setItem(LEGACY_OWNER_UID_KEY, user.uid);
      } catch {
        // Ignore storage errors
      }
      setLegacyImportStatus("hidden");
    }
  }, [legacyImportStatus, user, updateLocalData]);

  const handleManualSync = () => {
    void saveSnapshot(dataRef.current, true);
  };

  const handleUseCloudCopy = () => {
    const cloudData = syncConflict?.data;
    if (!cloudData) return;
    if (
      !window.confirm(
        "Replace this device's saved copy with the cloud copy? Unsynced changes on this device will be discarded.",
      )
    ) {
      return;
    }
    dataRef.current = cloudData;
    setData(cloudData);
    lastWrittenDataRef.current = serializeSyncData(cloudData);
    updateSyncConflict(null);
    setSyncError("");
    setSyncStatus("synced");
  };

  const handleKeepDeviceCopy = () => {
    if (
      !window.confirm(
        syncConflict?.data
          ? "Replace the cloud copy with this device's saved copy? This changes the data used on every device."
          : "The cloud copy is missing. Restore it using this device's saved copy?",
      )
    ) {
      return;
    }
    void saveSnapshot(dataRef.current, true, true);
  };

  useEffect(() => {
    const handleOnline = () => {
      if (initialCloudLoadRef.current) {
        void saveSnapshot(dataRef.current, true);
      }
    };
    window.addEventListener("online", handleOnline);
    return () => window.removeEventListener("online", handleOnline);
  }, [saveSnapshot]);

  const handleSignOut = async () => {
    if (Number(dataRef.current.lastUpdated) > 0) {
      if (!initialCloudLoadRef.current) {
        if (
          !window.confirm(
            "Your cloud data has not finished loading. Sign out anyway? Any changes made now will remain only in this browser.",
          )
        ) {
          return;
        }
      } else if (
        !(await saveSnapshot(dataRef.current, true)) &&
        !window.confirm(
          "The latest changes could not be synced. They remain only in this browser.",
        )
      ) {
        return;
      }
    }
    try {
      await onSignOut();
      localStorage.removeItem(getAppActivityStorageKey(user.uid));
    } catch (error) {
      setSyncError(error.message || "Unable to sign out.");
    }
  };

  if (!dataReady) {
    return (
      <div className={`min-h-screen flex items-center justify-center p-4 ${theme === "dark" ? "theme-dark" : "theme-light"}`}>
        <p className="text-sm font-semibold hm-text-muted">
          Loading your private account data…
        </p>
      </div>
    );
  }

  if (legacyImportStatus === "checking") {
    return (
      <div className={`min-h-screen flex items-center justify-center p-4 ${theme === "dark" ? "theme-dark" : "theme-light"}`}>
        <p className="text-sm font-semibold hm-text-muted">
          Checking this device for old data…
        </p>
      </div>
    );
  }

  if (startWithTransactionShortcut) {
    return (
      <div
        className={`min-h-screen ${theme === "dark" ? "theme-dark" : "theme-light"}`}
      >
        <div className="mx-auto max-w-lg px-4 pt-5">
          <div className="flex items-center justify-between">
            <div>
              <span className="text-[10px] font-bold uppercase tracking-widest hm-text-muted">
                Hanakasu Mantri
              </span>
              <h1 className="text-base font-extrabold">Quick transaction</h1>
            </div>
            <button
              type="button"
              onClick={() => window.location.replace("/")}
              className="text-xs font-bold hm-text-muted cursor-pointer"
            >
              Close
            </button>
          </div>
          <p className="mt-2 text-[11px] hm-text-muted">
            Quick entry is available while the rest of the app remains locked.
          </p>
        </div>
        {modalOpen ? (
          <TransactionModal
            key="quick-transaction"
            isOpen
            onClose={() => setModalOpen(false)}
            onSave={(transaction) => {
              handleSaveTransaction(transaction);
              setQuickEntrySaved(true);
            }}
            onAddSubcategory={addSubcategory}
            computedAccounts={finState.computedAccounts}
            primaryAccountId={data.settings.primaryAccountId}
            emergencyReserve={data.emergencyReserve}
            emergencyReserveBalance={finState.emergencyReserveBalance}
            categories={data.categories}
            showAccountBalances={false}
          />
        ) : (
          <div className="mx-auto mt-8 max-w-lg px-4">
            <div className="hm-surface hm-border rounded-2xl border p-5 text-sm font-semibold">
              {quickEntrySaved ? "Transaction saved." : "Quick entry closed."}
              <button
                type="button"
                onClick={() => window.location.replace("/")}
                className="hm-btn-primary mt-4 block rounded-xl px-4 py-2 text-xs font-bold cursor-pointer"
              >
                Done
              </button>
            </div>
          </div>
        )}
      </div>
    );
  }

  if (!unlocked && data.settings?.pinCode) {
    return (
      <div
        className={`min-h-screen flex items-center justify-center p-4 ${theme === "dark" ? "theme-dark" : "theme-light"}`}
      >
        <div className="max-w-xs w-full hm-surface hm-border border rounded-2xl p-6 text-center space-y-4">
          <div className="w-12 h-12 rounded-xl hm-btn-primary flex items-center justify-center mx-auto">
            <Lock size={20} />
          </div>
          <h2 className="text-sm font-extrabold uppercase tracking-wider">
            Hanakasu Mantri Locked
          </h2>
          <input
            type="password"
            inputMode="numeric"
            pattern="[0-9]*"
            maxLength={4}
            autoFocus
            value={pinInput}
            onChange={(e) => {
              const val = e.target.value.replace(/\D/g, "").slice(0, 4);
              setPinInput(val);
              if (val === data.settings.pinCode) setUnlocked(true);
            }}
            placeholder="••••"
            className="hm-input font-mono-num w-full text-center text-lg font-extrabold tracking-widest"
          />
          {data.settings.biometricEnabled && data.settings.biometricCredentialId && (
            <button
              type="button"
              onClick={() => void handleBiometricUnlock()}
              disabled={biometricBusy}
              className="mx-auto flex items-center justify-center gap-2 rounded-xl border hm-border px-4 py-2.5 text-xs font-bold cursor-pointer disabled:opacity-50"
            >
              <Fingerprint size={16} />
              {biometricBusy ? "Verifying…" : "Unlock with biometrics"}
            </button>
          )}
          {biometricError && (
            <p role="alert" className="text-xs text-rose-500">{biometricError}</p>
          )}
        </div>
      </div>
    );
  }

  return (
    <div
      className={`min-h-screen flex transition-colors ${theme === "dark" ? "theme-dark" : "theme-light"}`}
    >
      {toastAlert && (
        <div className="fixed top-4 right-4 z-50 max-w-sm hm-surface hm-border border px-4 py-3 rounded-xl shadow-2xl flex items-start gap-2.5 text-xs font-bold">
          <BellRing size={15} className="shrink-0 mt-0.5" />
          <span>{toastAlert}</span>
        </div>
      )}

      <Sidebar
        activeTab={activeTab}
        setActiveTab={navigateToTab}
        onOpenQuickAdd={openQuickAdd}
        alertCount={totalActiveAlerts}
      />

      <div className="flex-1 flex flex-col min-w-0 pb-24 lg:pb-12">
        <Header
          selectedMonth={selectedMonth}
          setSelectedMonth={setSelectedMonth}
          hideBalances={data.settings.hideBalances}
          onToggleHide={() =>
            updateLocalData((prev) => ({
              ...prev,
              settings: {
                ...prev.settings,
                hideBalances: !prev.settings.hideBalances,
              },
            }))
          }
          theme={theme}
          onToggleTheme={() =>
            updateLocalData((prev) => ({
              ...prev,
              settings: {
                ...prev.settings,
                theme: prev.settings.theme === "dark" ? "light" : "dark",
              },
            }))
          }
          profile={data.profile}
          alertCount={totalActiveAlerts}
          syncStatus={syncStatus}
          syncError={syncError}
          showQuickEntry={!["overview", "transactions"].includes(activeTab)}
          onManualCloudSync={handleManualSync}
          onSignOut={handleSignOut}
          onOpenQuickAdd={openQuickAdd}
          onNavigate={navigateToTab}
        />

        <main className="max-w-6xl w-full mx-auto px-4 sm:px-8 pt-8">
          {syncConflict && (
            <div
              role="alert"
              className="mb-5 space-y-3 rounded-xl border border-amber-500/40 bg-amber-500/10 p-4 text-sm"
            >
              <h2 className="font-bold">
                {syncError || "This device and the cloud both have changes."}
              </h2>
              <p className="text-xs hm-text-muted">
                {syncConflict.data
                  ? "Review both copies before choosing. The app will not merge financial records automatically."
                  : "The cloud copy is missing. Your device copy is still available to restore syncing."}
              </p>
              <div className="grid gap-2 text-xs sm:grid-cols-2">
                <div className="rounded-lg border hm-border p-3">
                  <p className="font-bold">This device</p>
                  <p className="mt-1 hm-text-muted">
                    Last changed: {formatSyncTimestamp(data.lastUpdated)}
                  </p>
                  <p className="mt-1 hm-text-muted">
                    {getSyncSnapshotSummary(data)}
                  </p>
                </div>
                <div className="rounded-lg border hm-border p-3">
                  <p className="font-bold">Cloud copy</p>
                  {syncConflict.data ? (
                    <>
                      <p className="mt-1 hm-text-muted">
                        Last changed: {formatSyncTimestamp(syncConflict.data.lastUpdated)}
                      </p>
                      <p className="mt-1 hm-text-muted">
                        {getSyncSnapshotSummary(syncConflict.data)}
                      </p>
                    </>
                  ) : (
                    <p className="mt-1 hm-text-muted">
                      No cloud copy is available. You can restore it from this device.
                    </p>
                  )}
                </div>
              </div>
              <div className="flex flex-col gap-2 sm:flex-row">
                {syncConflict.data && (
                  <button
                    type="button"
                    onClick={handleUseCloudCopy}
                    className="min-h-11 rounded-lg border hm-border px-3 py-2 text-xs font-bold cursor-pointer"
                  >
                    Replace this device with cloud copy
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleKeepDeviceCopy}
                  className="min-h-11 rounded-lg hm-btn-primary px-3 py-2 text-xs font-bold cursor-pointer"
                >
                  Replace cloud copy with this device
                </button>
              </div>
              <p className="text-[11px] hm-text-muted">
                {syncConflict.data
                  ? "Confirming either action permanently overwrites the other copy."
                  : "Restoring from this device uploads its copy to the cloud."}
              </p>
            </div>
          )}
          {syncStatus === "error" && !syncConflict && (
            <div
              role="alert"
              className="mb-5 flex flex-col gap-3 rounded-xl border border-rose-500/40 bg-rose-500/10 p-4 text-sm sm:flex-row sm:items-center sm:justify-between"
            >
              <span>{syncError}</span>
              <button
                type="button"
                onClick={handleManualSync}
                className="hm-btn-primary w-fit rounded-lg px-3 py-2 text-xs font-bold cursor-pointer"
              >
                Retry sync
              </button>
            </div>
          )}
          {activeTab === "overview" && (
            <OverviewView
              finState={finState}
              data={data}
              hideBalances={data.settings.hideBalances}
              onToggleBankInTotal={(bankId) =>
                updateLocalData((prev) => ({
                  ...prev,
                  accounts: prev.accounts.map((a) =>
                    a.id === bankId
                      ? {
                          ...a,
                          includeInTotalBank: a.includeInTotalBank === false,
                        }
                      : a,
                  ),
                }))
              }
              onUpdateSpendLimit={(newLimit) =>
                updateLocalData((prev) => ({
                  ...prev,
                  settings: { ...prev.settings, monthlySpendLimit: newLimit },
                }))
              }
              onNavigate={navigateToTab}
            />
          )}

          {activeTab === "transactions" && (
            <TransactionsView
              data={data}
              hideBalances={data.settings.hideBalances}
              onOpenQuickAdd={() => {
                openQuickAdd();
              }}
              onEditTx={(tx) => openTransactionModal(tx)}
              onUpdateTxDirect={handleSaveTransaction}
              onDeleteTx={handleDeleteTransaction}
              onCreateManualAlert={(tx) => {
                updateLocalData((prev) => ({
                  ...prev,
                  manualAlerts: [
                    {
                      id: "malert_" + Date.now(),
                      title: `Reminder: ${tx.subcategory || tx.description || "Transaction"}`,
                      amount: tx.amount,
                      alertDate: tx.date,
                    },
                    ...(prev.manualAlerts || []),
                  ],
                }));
                dispatchAlert(
                  `Reminder scheduled for "${tx.subcategory || tx.description || "Transaction"}" (${formatINR(tx.amount)}).`,
                  "PAYMENT REMINDER",
                );
              }}
              lastDeletedTx={lastDeletedTx}
              onUndoDelete={handleUndoDelete}
            />
          )}

          {activeTab === "accounts" && (
            <AccountsView
              data={data}
              finState={finState}
              hideBalances={data.settings.hideBalances}
              primaryAccountId={data.settings.primaryAccountId}
              onSetPrimaryAccount={(id) =>
                updateLocalData((prev) => ({
                  ...prev,
                  settings: { ...prev.settings, primaryAccountId: id },
                }))
              }
              onAlterBalance={handleAlterBalance}
              onPayCreditCard={handlePayCreditCard}
              onTogglePinHome={handleTogglePinHome}
              onUpdateAccountMeta={(id, chg) =>
                updateLocalData((prev) => ({
                  ...prev,
                  accounts: prev.accounts.map((a) =>
                    a.id === id ? { ...a, ...chg } : a,
                  ),
                }))
              }
              onAddAccount={(acc) =>
                updateLocalData((prev) => ({
                  ...prev,
                  accounts: [...prev.accounts, acc],
                }))
              }
              onArchiveAccount={handleArchiveAccount}
              onRestoreAccount={handleRestoreAccount}
              onDeleteArchivedAccount={handleDeleteArchivedAccount}
              getAccountArchiveBlockReason={getAccountArchiveBlockReason}
            />
          )}

          {activeTab === "categories" && (
            <CategoriesView
              data={data}
              selectedMonth={selectedMonth}
              hideBalances={data.settings.hideBalances}
              onChangeMonth={setSelectedMonth}
              onAddCategory={handleAddCategory}
              onUpdateCategory={handleUpdateCategory}
            />
          )}

          {activeTab === "goals" && (
            <GoalsView
              data={data}
              finState={finState}
              hideBalances={data.settings.hideBalances}
              onDispatchAlert={dispatchAlert}
              onAddGoal={(g) =>
                updateLocalData((prev) => ({
                  ...prev,
                  goals: [g, ...prev.goals],
                }))
              }
              onUpdateGoal={(id, chg) =>
                updateLocalData((prev) => ({
                  ...prev,
                  goals: prev.goals.map((g) =>
                    g.id === id ? { ...g, ...chg } : g,
                  ),
                }))
              }
              onContributeGoal={(id, amt, accountId) => {
                const targetGoal = data.goals.find((g) => g.id === id);
                const sourceAccount = finState.computedAccounts.find(
                  (account) => account.id === accountId && account.isLiquid,
                );
                if (!sourceAccount || amt > sourceAccount.currentBalance) {
                  alert("Choose an account with enough available balance.");
                  return;
                }
                const newTx = {
                  id: "tx_goal_" + Date.now(),
                  type: "goal_contrib",
                  amount: amt,
                  date: getTodayISO(),
                  time: new Date().toLocaleTimeString("en-IN", {
                    hour: "2-digit",
                    minute: "2-digit",
                    hour12: true,
                  }),
                  accountId: sourceAccount.id,
                  categoryId: "cat_other",
                  subcategory: "Goal Contribution",
                  description: `Goal: ${targetGoal?.name || "Reserve"}`,
                  goalId: id,
                  createdAt: Date.now(),
                };
                updateLocalData((prev) =>
                  applyLinkedContributionChange(
                    {
                      ...prev,
                      transactions: [newTx, ...prev.transactions],
                    },
                    null,
                    newTx,
                  ),
                );
              }}
              onArchiveGoal={(id) => {
                const goal = data.goals.find((item) => item.id === id);
                if (!goal || !window.confirm(
                  `Archive ${goal.name}? Contributions stay in the ledger, and the saved goal amount is excluded from net worth until restored.`,
                )) return;
                updateLocalData((prev) => ({
                  ...prev,
                  goals: prev.goals.map((item) =>
                    item.id === id ? { ...item, isArchived: true } : item,
                  ),
                }));
                showConfirmation("Goal archived; its ledger history was kept.");
              }}
              onRestoreGoal={(id) => {
                updateLocalData((prev) => ({
                  ...prev,
                  goals: prev.goals.map((item) =>
                    item.id === id ? { ...item, isArchived: false } : item,
                  ),
                }));
                showConfirmation("Goal restored to net worth.");
              }}
              onDeleteArchivedGoal={(id) => {
                const goal = data.goals.find((item) => item.id === id);
                if (!goal?.isArchived) {
                  alert("Only archived goals can be permanently deleted.");
                  return;
                }
                if (!window.confirm(
                  `Permanently delete ${goal.name}? Its ledger contributions will remain, but the goal and its saved total cannot be restored.`,
                )) return;
                updateLocalData((prev) => ({
                  ...prev,
                  goals: prev.goals.filter((item) => item.id !== id),
                }));
                showConfirmation("Archived goal deleted. Its ledger contributions were retained.");
              }}
            />
          )}

          {activeTab === "reports" && (
            <ReportsView
              finState={finState}
              data={data}
              hideBalances={data.settings.hideBalances}
              onAlterBalance={handleAlterBalance}
              onUpdateEmergencyReserve={handleUpdateEmergencyReserve}
              onWithdrawEmergencyReserve={handleWithdrawEmergencyReserve}
              onAddInvestment={(inv) => {
                const investment = { ...inv };
                const sipStartDate = investment.sipStartDate;
                delete investment.sipStartDate;
                const isSip = investment.type === "Mutual Fund (SIP)";
                const sipDay = Number(sipStartDate?.split("-")[2]);
                const sipAmount = Number(investment.sipAmount);
                const fundingAccount = data.accounts.find(
                  (account) =>
                    account.id === investment.accountId &&
                    account.type !== "credit" &&
                    !account.isArchived,
                );
                if (
                  isSip &&
                  (!Number.isFinite(sipAmount) ||
                    sipAmount <= 0 ||
                    !parseLocalDateISO(sipStartDate) ||
                    !fundingAccount ||
                    !Number.isInteger(sipDay) ||
                    sipDay < 1 ||
                    sipDay > 31)
                ) {
                  alert("Choose an active cash or bank account and a valid first SIP date.");
                  return;
                }
                const autopayRule = isSip
                  ? {
                      id: `auto_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
                      title: `SIP: ${investment.name}`,
                      category: "SIP",
                      amount: sipAmount,
                      frequency: "Monthly",
                      deductDate: sipStartDate,
                      deductDay: sipDay,
                      accountId: fundingAccount.id,
                      linkedInvestmentId: investment.id,
                    }
                  : null;
                updateLocalData((prev) => ({
                  ...prev,
                  investments: [...prev.investments, investment],
                  ...(autopayRule
                    ? { autopayRules: [...(prev.autopayRules || []), autopayRule] }
                    : {}),
                }));
                showConfirmation(
                  isSip
                    ? "SIP added and linked to a monthly Autopay rule."
                    : "Holding added.",
                );
              }}
              onUpdateInvestment={(id, chg) =>
                updateLocalData((prev) => ({
                  ...prev,
                  investments: prev.investments.map((i) =>
                    i.id === id ? { ...i, ...chg } : i,
                  ),
                  autopayRules: (prev.autopayRules || []).map((rule) =>
                    rule.linkedInvestmentId === id
                      ? {
                          ...rule,
                          amount: Number(chg.sipAmount ?? rule.amount) || 0,
                          deductDay: Number(chg.sipDay ?? rule.deductDay) || 1,
                        }
                      : rule,
                  ),
                }))
              }
              onArchiveInvestment={(id) => {
                const investment = data.investments.find((item) => item.id === id);
                if (!investment) return;
                const linkedRule = (data.autopayRules || []).find(
                  (rule) => rule.linkedInvestmentId === id,
                );
                if (linkedRule) {
                  alert(`Update or remove the linked autopay rule “${linkedRule.title}” before archiving this holding.`);
                  return;
                }
                if (!window.confirm(
                  `Archive ${investment.name}? Its history will remain, but its value will be excluded from Wealth totals until restored.`,
                )) return;
                updateLocalData((prev) => ({
                  ...prev,
                  investments: prev.investments.map((item) =>
                    item.id === id ? { ...item, isArchived: true } : item,
                  ),
                }));
                showConfirmation("Holding archived; its ledger history was kept.");
              }}
              onRestoreInvestment={(id) => {
                updateLocalData((prev) => ({
                  ...prev,
                  investments: prev.investments.map((item) =>
                    item.id === id ? { ...item, isArchived: false } : item,
                  ),
                }));
                showConfirmation("Holding restored to Wealth totals.");
              }}
              onDeleteArchivedInvestment={(id) => {
                const investment = data.investments.find((item) => item.id === id);
                if (!investment?.isArchived) {
                  alert("Only archived holdings can be permanently deleted.");
                  return;
                }
                const linkedRule = (data.autopayRules || []).find(
                  (rule) => rule.linkedInvestmentId === id,
                );
                if (linkedRule) {
                  alert(`Update or remove the linked Autopay rule “${linkedRule.title}” before deleting this holding.`);
                  return;
                }
                if (!window.confirm(
                  `Permanently delete ${investment.name}? Ledger contributions will remain, but the holding and its totals cannot be restored.`,
                )) return;
                updateLocalData((prev) => ({
                  ...prev,
                  investments: prev.investments.filter((item) => item.id !== id),
                }));
                showConfirmation("Archived holding deleted. Its ledger contributions were retained.");
              }}
            />
          )}

          {activeTab === "autopay" && (
            <AutopayAlertsView
              data={data}
              finState={finState}
              hideBalances={data.settings.hideBalances}
              onAddAutopay={(r) => {
                if (
                  !data.accounts.some(
                    (account) => account.id === r.accountId &&
                      account.type !== "credit" &&
                      !account.isArchived,
                  ) ||
                  !Number.isFinite(Number(r.amount)) ||
                  Number(r.amount) <= 0 ||
                  (r.category === "SIP" &&
                    r.linkedInvestmentId !== "__create__" &&
                    !data.investments.some(
                      (investment) =>
                        investment.id === r.linkedInvestmentId &&
                        !investment.isArchived,
                    ))
                ) {
                  alert("Choose an active account, a valid amount, and an active linked holding for SIP rules.");
                  return;
                }
                updateLocalData((prev) => {
                  const rule = { ...r };
                  const investments = [...(prev.investments || [])];
                  if (rule.category === "SIP") {
                    if (rule.linkedInvestmentId === "__create__") {
                      const investmentId = `inv_${Date.now()}`;
                      const name =
                        rule.title.replace(/^SIP:\s*/i, "").trim() ||
                        rule.title.trim();
                      investments.push({
                        id: investmentId,
                        name,
                        brand: name.toLowerCase(),
                        type: "Mutual Fund",
                        investmentMode: "SIP (Monthly)",
                        investedAmount: 0,
                        currentValue: 0,
                        currentValueManuallyUpdated: false,
                        sipAmount: Number(rule.amount) || 0,
                        sipDay: Number(rule.deductDay) || 1,
                        accountId: rule.accountId || "",
                      });
                      rule.linkedInvestmentId = investmentId;
                    } else {
                      const investment = investments.find(
                        (item) => item.id === rule.linkedInvestmentId,
                      );
                      if (investment) {
                        investment.sipAmount = Number(rule.amount) || 0;
                        investment.sipDay = Number(rule.deductDay) || 1;
                        investment.investmentMode = "SIP (Monthly)";
                      }
                    }
                  }
                  return {
                    ...prev,
                    autopayRules: [...(prev.autopayRules || []), rule],
                    investments,
                  };
                });
              }}
              onUpdateAutopay={(id, chg) =>
                updateLocalData((prev) => {
                  const existingRule = prev.autopayRules.find((rule) => rule.id === id);
                  if (!existingRule) return prev;
                  const updatedRule = { ...existingRule, ...chg };
                  if (updatedRule.category !== "SIP") {
                    delete updatedRule.linkedInvestmentId;
                  }
                  const investments = prev.investments.map((investment) =>
                    updatedRule.category === "SIP" &&
                    investment.id === updatedRule.linkedInvestmentId
                      ? {
                          ...investment,
                          sipAmount: Number(updatedRule.amount) || 0,
                          sipDay: Number(updatedRule.deductDay) || 1,
                          investmentMode: "SIP (Monthly)",
                        }
                      : investment,
                  );
                  return {
                    ...prev,
                    autopayRules: prev.autopayRules.map((rule) =>
                      rule.id === id ? updatedRule : rule,
                    ),
                    investments,
                  };
                })
              }
              onDeleteAutopay={(id) =>
                updateLocalData((prev) => ({
                  ...prev,
                  autopayRules: prev.autopayRules.filter((r) => r.id !== id),
                }))
              }
              onExecuteAutopayNow={handleExecuteAutopay}
              onUpdateSpendLimit={(newLimit) =>
                updateLocalData((prev) => ({
                  ...prev,
                  settings: { ...prev.settings, monthlySpendLimit: newLimit },
                }))
              }
              onAddManualAlert={(ma) =>
                updateLocalData((prev) => ({
                  ...prev,
                  manualAlerts: [ma, ...(prev.manualAlerts || [])],
                }))
              }
              onDeleteManualAlert={(id) =>
                updateLocalData((prev) => ({
                  ...prev,
                  manualAlerts: prev.manualAlerts.filter((m) => m.id !== id),
                }))
              }
              onDispatchAlert={dispatchAlert}
              onClearEmailRequestLogs={() => {
                updateLocalData((prev) => ({ ...prev, alertLogs: [] }));
                showConfirmation("All email request logs were deleted.");
              }}
            />
          )}

          {activeTab === "profile" && (
            <ProfileModal
              data={data}
              theme={theme}
              onSaveProfileAndSettings={(newProfile, newSettings) =>
                updateLocalData((prev) => ({
                  ...prev,
                  profile: newProfile,
                  settings: newSettings,
                }))
              }
              onExportJSON={() => {
                const blob = new Blob([JSON.stringify(data, null, 2)], {
                  type: "application/json",
                });
                const url = URL.createObjectURL(blob);
                const a = document.createElement("a");
                a.href = url;
                a.download = `hanakasu-mantri-backup-${getTodayISO()}.json`;
                a.click();
              }}
              onImportJSON={(e) => {
                const file = e.target.files?.[0];
                if (!file) return;
                const reader = new FileReader();
                reader.onload = (ev) => {
                  try {
                    updateLocalData(
                      normalizeAppData(
                        {
                          ...INITIAL_APP_DATA,
                          ...JSON.parse(ev.target.result),
                        },
                        user,
                      ),
                    );
                  } catch {
                    alert("Invalid backup file");
                  }
                };
                reader.readAsText(file);
              }}
              onResetAll={() => updateLocalData(createDefaultUserData(user))}
              onClearTransactionsAndBalances={() => {
                updateLocalData((prev) => ({
                  ...prev,
                  transactions: [],
                  accounts: (prev.accounts || []).map((account) => ({
                    ...account,
                    openingBalance: 0,
                  })),
                }));
              }}
            />
          )}
        </main>
      </div>

      <TransactionModal
        key={modalOpen ? editingTx?.id || "new-transaction" : "closed"}
        isOpen={modalOpen}
        onClose={closeTransactionModal}
        onSave={handleSaveTransaction}
        onAddSubcategory={addSubcategory}
        computedAccounts={finState.computedAccounts}
        primaryAccountId={data.settings.primaryAccountId}
        emergencyReserve={data.emergencyReserve}
        emergencyReserves={data.emergencyReserves}
        reserveBalances={finState.emergencyReserves}
        categories={data.categories}
        editingTx={editingTx}
      />
      {["overview", "transactions"].includes(activeTab) && (
        <button
          type="button"
          onClick={openQuickAdd}
          aria-label="New transaction"
          title="New transaction"
          className="fixed bottom-24 right-5 z-30 flex h-14 w-14 items-center justify-center rounded-full hm-btn-primary shadow-xl transition hover:scale-105 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-current lg:bottom-8 lg:right-8"
        >
          <Plus size={24} strokeWidth={2.5} />
        </button>
      )}
    </div>
  );
}
