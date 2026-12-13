import React, { useState, useEffect } from 'react';
import axios from 'axios';
import { MessageSquare, RefreshCw, Send, CheckCircle2 } from 'lucide-react';
import { db, authPromise } from '../utils/firebase';
import { doc, getDoc, setDoc } from 'firebase/firestore';

function resolveTargetStore(activeStore) {
  if (!activeStore || activeStore === 'ALL') return 'STORE_NIGDHU_002';
  if (activeStore === 'STORE_01') return 'DEMO_STORE_001';
  return activeStore;
}

/**
 * Shared Branch WhatsApp Group Picker used by both OwnerHubTab and AutomationEngineTab
 * so Nigdhu owner bill & closing alerts stay completely separate from Pundri.
 */
export default function WhatsappGroupPickerCard({
  API_BASE = '',
  activeStore = 'STORE_NIGDHU_002',
  storeName = 'Cobb Nigdhu',
  darkMode = true,
  ownerGroupId: controlledGroupId,
  ownerGroupName: controlledGroupName,
  onGroupChange = null,
  addToast = null
}) {
  const isControlled = typeof onGroupChange === 'function';
  const [internalGroupId, setInternalGroupId] = useState('');
  const [internalGroupName, setInternalGroupName] = useState('');
  const [availableGroups, setAvailableGroups] = useState([]);
  const [connectedPhone, setConnectedPhone] = useState('');
  const [connectedName, setConnectedName] = useState('');
  const [loadingGroups, setLoadingGroups] = useState(false);
  const [groupsNotice, setGroupsNotice] = useState('');
  const [testingGroup, setTestingGroup] = useState(false);
  const [savingGroup, setSavingGroup] = useState(false);

  const activeGroupId = isControlled ? (controlledGroupId || '') : internalGroupId;
  const activeGroupName = isControlled ? (controlledGroupName || '') : internalGroupName;

  useEffect(() => {
    if (isControlled) return;
    let cancelled = false;
    const target = resolveTargetStore(activeStore);

    (async () => {
      try {
        const raw = localStorage.getItem(`cobb_store_config_${target}`) || localStorage.getItem('cobb_store_config');
        if (raw) {
          const parsed = JSON.parse(raw);
          if (!cancelled && parsed?.storeProfile) {
            setInternalGroupId(parsed.storeProfile.ownerGroupId || '');
            setInternalGroupName(parsed.storeProfile.ownerGroupName || '');
          }
        }
      } catch (e) {}

      if (db) {
        try {
          if (authPromise) await authPromise;
          const snap = await getDoc(doc(db, 'stores', target, 'data', 'store_config'));
          if (!cancelled && snap.exists()) {
            const sp = snap.data()?.storeProfile || {};
            if (sp.ownerGroupId !== undefined) setInternalGroupId(sp.ownerGroupId || '');
            if (sp.ownerGroupName !== undefined) setInternalGroupName(sp.ownerGroupName || '');
            return;
          }
        } catch (e) {}
      }

      if (API_BASE) {
        try {
          const res = await axios.get(`${API_BASE}/api/config/current?t=${Date.now()}`, { timeout: 3000 });
          const sp = res.data?.config?.storeProfile;
          if (!cancelled && sp) {
            setInternalGroupId(sp.ownerGroupId || '');
            setInternalGroupName(sp.ownerGroupName || '');
          }
        } catch (e) {}
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [activeStore, API_BASE, isControlled]);

  const persistGroupChange = async (id, name, successMessage) => {
    setSavingGroup(true);
    setGroupsNotice('');
    try {
      if (isControlled) {
        await onGroupChange(id, name, successMessage);
        return;
      }

      setInternalGroupId(id);
      setInternalGroupName(name);
      const target = resolveTargetStore(activeStore);

      try {
        const key = `cobb_store_config_${target}`;
        const existing = JSON.parse(localStorage.getItem(key) || localStorage.getItem('cobb_store_config') || '{}');
        const updated = {
          ...existing,
          storeProfile: { ...(existing.storeProfile || {}), ownerGroupId: id, ownerGroupName: name }
        };
        localStorage.setItem(key, JSON.stringify(updated));
        localStorage.setItem('cobb_store_config', JSON.stringify(updated));
      } catch (e) {}

      if (db) {
        if (authPromise) await authPromise;
        await setDoc(doc(db, 'stores', target, 'data', 'store_config'), {
          storeProfile: { ownerGroupId: id, ownerGroupName: name },
          lastUpdated: new Date().toISOString()
        }, { merge: true });
      }

      if (API_BASE) {
        await axios.post(`${API_BASE}/api/config/save`, {
          storeProfile: { ownerGroupId: id, ownerGroupName: name }
        }, { timeout: 3500 }).catch(() => {});
      }

      setGroupsNotice(successMessage);
      addToast?.(successMessage);
    } finally {
      setSavingGroup(false);
    }
  };

  const handleLoadWhatsappGroups = async () => {
    setLoadingGroups(true);
    setGroupsNotice('');
    let fetchedGroups = [];
    let liveFailed = false;
    let errorNote = '';

    if (API_BASE) {
      try {
        const res = await axios.get(`${API_BASE}/api/whatsapp/groups?t=${Date.now()}`, { timeout: 9000 });
        if (res.data?.success && Array.isArray(res.data.groups)) {
          fetchedGroups = res.data.groups;
          if (res.data.connectedPhone) setConnectedPhone(res.data.connectedPhone);
          if (res.data.connectedName) setConnectedName(res.data.connectedName);
        } else {
          liveFailed = true;
          errorNote = res.data?.error || 'Could not load groups from WhatsApp Gateway.';
        }
      } catch (err) {
        liveFailed = true;
        errorNote = err.response?.data?.error || 'Local WhatsApp Gateway is offline or connecting.';
      }
    }

    if (fetchedGroups.length === 0 && db) {
      try {
        if (authPromise) await authPromise;
        const snap = await getDoc(doc(db, 'stores', resolveTargetStore(activeStore), 'data', 'whatsapp_groups'));
        if (snap.exists() && Array.isArray(snap.data()?.groups)) {
          fetchedGroups = snap.data().groups;
          if (snap.data()?.connectedPhone) setConnectedPhone(snap.data().connectedPhone);
          if (snap.data()?.connectedName) setConnectedName(snap.data().connectedName);
          if (fetchedGroups.length > 0 && liveFailed) {
            errorNote = 'Showing last synced WhatsApp Groups from Cloud.';
          }
        }
      } catch (e) {}
    }

    const sorted = [...fetchedGroups].sort((a, b) => {
      const aMatch = /nigdhu|cobb|bill|owner/i.test(a.name || '') ? 1 : 0;
      const bMatch = /nigdhu|cobb|bill|owner/i.test(b.name || '') ? 1 : 0;
      if (aMatch !== bMatch) return bMatch - aMatch;
      return (Number(b.timestamp) || 0) - (Number(a.timestamp) || 0);
    });

    setAvailableGroups(sorted);
    if (errorNote) {
      setGroupsNotice(errorNote);
    } else if (sorted.length === 0) {
      const numLabel = connectedPhone ? `+${connectedPhone}` : 'this linked store WhatsApp number';
      setGroupsNotice(`No WhatsApp Groups found on ${numLabel}. Add ${numLabel} to your WhatsApp group on your phone, then tap Load WhatsApp Groups again.`);
    }
    setLoadingGroups(false);
  };

  const handleTestOwnerGroup = async () => {
    if (!activeGroupId) return;
    setTestingGroup(true);
    try {
      const res = await axios.post(`${API_BASE}/api/whatsapp/test-owner-group`, {
        groupId: activeGroupId,
        groupName: activeGroupName
      }, { timeout: 9000 });
      if (res.data?.success) {
        const okMsg = `✅ Test alert sent to "${activeGroupName}"! Check WhatsApp.`;
        setGroupsNotice(okMsg);
        addToast?.(okMsg);
      } else {
        const errMsg = `⚠️ ${res.data?.error || 'Could not send test to group.'}`;
        setGroupsNotice(errMsg);
        addToast?.(errMsg);
      }
    } catch (err) {
      const errMsg = `⚠️ ${err.response?.data?.error || 'Connect Store PC Gateway to send test alert.'}`;
      setGroupsNotice(errMsg);
      addToast?.(errMsg);
    } finally {
      setTestingGroup(false);
    }
  };

  return (
    <div className={`p-4 sm:p-5 rounded-2xl border space-y-3 ${
      activeGroupId
        ? (darkMode ? 'bg-emerald-500/10 border-emerald-500/30 text-white' : 'bg-emerald-50 border-emerald-200 text-slate-900')
        : (darkMode ? 'bg-amber-500/10 border-amber-500/30 text-white' : 'bg-amber-50 border-amber-200 text-slate-900')
    }`}>
      <div className="flex items-start justify-between gap-3 flex-wrap">
        <div className="space-y-1">
          <div className="flex items-center gap-2 flex-wrap">
            <MessageSquare className={`w-4 h-4 ${activeGroupId ? 'text-emerald-400' : 'text-amber-400'}`} />
            <span className="text-xs sm:text-sm font-black uppercase tracking-wider">
              Dedicated Branch WhatsApp Group
            </span>
            <span className={`px-2 py-0.5 rounded-full text-[10px] font-black uppercase ${
              activeGroupId
                ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30'
                : 'bg-amber-500/20 text-amber-300 border border-amber-500/30'
            }`}>
              {activeGroupId ? 'Group Active' : 'Using Personal Chat'}
            </span>
          </div>
          {activeGroupId ? (
            <p className={`text-xs ${darkMode ? 'text-emerald-200' : 'text-emerald-800'}`}>
              Sending <strong>ALL Nigdhu bills, void alerts, EOD reports & escalations ONLY</strong> to group:{' '}
              <strong className="underline">{activeGroupName || activeGroupId}</strong>. Personal owner DMs are paused.
            </p>
          ) : (
            <p className={`text-xs leading-relaxed ${darkMode ? 'text-amber-200/90' : 'text-amber-900'}`}>
              1. Create a WhatsApp group on your phone (e.g. <strong>Cobb Nigdhu Bills</strong>) with the store number & all owners.<br />
              2. Tap <strong>Load WhatsApp Groups</strong> below and select it in 1 click.
            </p>
          )}
          {connectedPhone && (
            <div className={`text-[11px] font-mono px-2.5 py-1 rounded-lg inline-block mt-1 ${
              darkMode ? 'bg-black/40 text-emerald-300 border border-white/10' : 'bg-white text-emerald-800 border border-emerald-200'
            }`}>
              Paired Store WhatsApp: <strong>+{connectedPhone}</strong>{connectedName ? ` (${connectedName})` : ''}
            </div>
          )}
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <button
            type="button"
            onClick={handleLoadWhatsappGroups}
            disabled={loadingGroups}
            className={`px-3 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 transition-all active:scale-95 cursor-pointer ${
              darkMode ? 'bg-white/10 hover:bg-white/15 text-white border border-white/15' : 'bg-white hover:bg-slate-50 text-slate-800 border border-slate-300'
            }`}
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loadingGroups ? 'animate-spin' : ''}`} />
            <span>{loadingGroups ? 'Loading Groups...' : 'Load WhatsApp Groups'}</span>
          </button>

          {activeGroupId && (
            <>
              <button
                type="button"
                onClick={handleTestOwnerGroup}
                disabled={testingGroup}
                className="px-3 py-2 rounded-xl text-xs font-bold bg-emerald-600 hover:bg-emerald-500 text-white flex items-center gap-1.5 transition-all active:scale-95 cursor-pointer disabled:opacity-50"
              >
                <Send className="w-3.5 h-3.5" />
                <span>{testingGroup ? 'Sending...' : 'Send Test to Group'}</span>
              </button>
              <button
                type="button"
                disabled={savingGroup}
                onClick={() => persistGroupChange('', '', '✅ Switched Nigdhu owner alerts back to Personal Numbers.')}
                className={`px-3 py-2 rounded-xl text-xs font-bold transition-all active:scale-95 cursor-pointer disabled:opacity-50 ${
                  darkMode ? 'bg-rose-500/15 hover:bg-rose-500/25 text-rose-300 border border-rose-500/30' : 'bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200'
                }`}
              >
                Switch Back to Personal Numbers
              </button>
            </>
          )}
        </div>
      </div>

      {groupsNotice && (
        <div className={`text-xs px-3 py-2 rounded-xl ${darkMode ? 'bg-black/40 text-amber-300' : 'bg-white/80 text-amber-800'}`}>
          {groupsNotice}
        </div>
      )}

      {availableGroups.length > 0 && (
        <div className="space-y-2 pt-1">
          <div className={`text-[11px] font-bold uppercase tracking-wider ${darkMode ? 'text-slate-300' : 'text-slate-600'}`}>
            Tap a WhatsApp Group to use for {storeName}:
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-56 overflow-y-auto pr-1">
            {availableGroups.map((grp) => {
              const isSelected = grp.id === activeGroupId;
              return (
                <button
                  key={grp.id}
                  type="button"
                  disabled={savingGroup}
                  onClick={() => persistGroupChange(grp.id, grp.name, `✅ Nigdhu alerts set to Group ONLY: "${grp.name}"`)}
                  className={`p-3 rounded-xl border text-left flex items-center justify-between gap-2 transition-all active:scale-98 cursor-pointer disabled:opacity-50 ${
                    isSelected
                      ? 'bg-emerald-500/20 border-emerald-400 text-white ring-1 ring-emerald-400/50'
                      : (darkMode ? 'bg-black/50 hover:bg-white/10 border-white/10 text-neutral-200' : 'bg-white hover:bg-slate-50 border-slate-200 text-slate-800')
                  }`}
                >
                  <div className="min-w-0">
                    <div className="text-xs font-bold truncate">{grp.name}</div>
                    {grp.participantCount > 0 && (
                      <div className="text-[11px] text-slate-400">{grp.participantCount} members</div>
                    )}
                  </div>
                  {isSelected ? (
                    <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                  ) : (
                    <span className="text-[11px] font-bold text-amber-400 shrink-0">Use Group</span>
                  )}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
