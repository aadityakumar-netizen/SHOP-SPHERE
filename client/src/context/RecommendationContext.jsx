import React, { createContext, useContext, useState, useEffect, useCallback, useRef } from 'react';
import { useAuth } from './AuthContext';
import recommendationService from '../services/recommendationService';

const GUEST_TOKEN_KEY = 'shopsphere_rec_guest_token';
const GUEST_OPTOUT_KEY = 'shopsphere_rec_guest_opt_out';

const RecommendationContext = createContext(null);

function readStoredGuestToken() {
  try {
    return localStorage.getItem(GUEST_TOKEN_KEY) || null;
  } catch {
    return null;
  }
}

function writeStoredGuestToken(token) {
  try {
    if (token) localStorage.setItem(GUEST_TOKEN_KEY, token);
    else localStorage.removeItem(GUEST_TOKEN_KEY);
  } catch {
    // Ignore storage errors (private browsing / quota)
  }
}

function readGuestOptOut() {
  try {
    return localStorage.getItem(GUEST_OPTOUT_KEY) === 'true';
  } catch {
    return false;
  }
}

function writeGuestOptOut(optedOut) {
  try {
    if (optedOut) localStorage.setItem(GUEST_OPTOUT_KEY, 'true');
    else localStorage.removeItem(GUEST_OPTOUT_KEY);
  } catch {
    // Ignore storage errors
  }
}

export function RecommendationProvider({ children }) {
  const { user, token: accountToken, isAuthenticated, loading: authLoading } = useAuth();
  const activeUserId = user?.id || user?._id || null;

  const [guestToken, setGuestToken] = useState(() => readStoredGuestToken());
  const [guestOptOut, setGuestOptOut] = useState(() => readGuestOptOut());
  // Never display another account's preference or guess an enabled state on a failed read.
  const [accountPreference, setAccountPreference] = useState(null);
  const [prefsAttempt, setPrefsAttempt] = useState(0);
  const currentPreference = accountPreference?.token === accountToken ? accountPreference : null;
  const prefsLoading = isAuthenticated && (!currentPreference || currentPreference.status === 'loading');
  const prefsError = isAuthenticated && currentPreference?.status === 'error';
  const personalizationEnabled = isAuthenticated
    ? currentPreference?.status === 'ready' && currentPreference.enabled
    : !guestOptOut;
  const refreshPreferences = useCallback(() => {
    setAccountPreference(null);
    setPrefsAttempt(n => n + 1);
  }, []);
  const [revision, setRevision] = useState(0);

  const prevActorRef = useRef(undefined);
  const actorEpochRef = useRef(0);
  const guestSessionPromiseRef = useRef(null);
  const recentViewCacheRef = useRef(new Map());

  const bumpRevision = useCallback(() => {
    setRevision((prev) => prev + 1);
  }, []);

  // Strict account-switch / login / logout isolation:
  // Always reset guest token and local dedupe cache whenever actor identity changes.
  // Guest activity is NEVER imported into authenticated accounts.
  useEffect(() => {
    if (authLoading) return;
    const actorKey = activeUserId ? `u:${activeUserId}` : 'guest';

    if (prevActorRef.current !== undefined && prevActorRef.current !== actorKey) {
      actorEpochRef.current += 1;
      writeStoredGuestToken(null);
      setGuestToken(null);
      guestSessionPromiseRef.current = null;
      recentViewCacheRef.current.clear();
      bumpRevision();
    } else if (actorKey !== 'guest' && guestToken) {
      // Initial mount as logged-in user: purge any leftover guest token immediately
      writeStoredGuestToken(null);
      setGuestToken(null);
    }

    prevActorRef.current = actorKey;
  }, [activeUserId, authLoading, guestToken, bumpRevision]);

  // Account preferences are authoritative; guests retain their local preference.
  useEffect(() => {
    if (authLoading || !isAuthenticated || !accountToken) return;
    let cancelled = false;
    setAccountPreference({ token:accountToken, status:'loading' });
    recommendationService.getPreferences().then(res => {
      if (!res?.success || typeof res.preferences?.personalizationEnabled !== 'boolean') throw new Error('Preference not confirmed');
      if (!cancelled) setAccountPreference({ token:accountToken, status:'ready', enabled:res.preferences.personalizationEnabled });
    }).catch(() => {
      if (!cancelled) setAccountPreference({ token:accountToken, status:'error' });
    });
    return () => { cancelled = true; };
  }, [isAuthenticated, accountToken, authLoading, prefsAttempt]);

  const ensureGuestToken = useCallback(async () => {
    if (authLoading || isAuthenticated || guestOptOut) return null;
    if (guestToken) return guestToken;
    if (guestSessionPromiseRef.current) return guestSessionPromiseRef.current;

    const startEpoch = actorEpochRef.current;
    guestSessionPromiseRef.current = recommendationService
      .createGuestSession()
      .then((token) => {
        if (actorEpochRef.current !== startEpoch) {
          // Account switched while guest token request was in flight — discard it
          return null;
        }
        if (token) {
          writeStoredGuestToken(token);
          setGuestToken(token);
        }
        return token;
      })
      .catch(() => null)
      .finally(() => {
        if (actorEpochRef.current === startEpoch) {
          guestSessionPromiseRef.current = null;
        }
      });

    return guestSessionPromiseRef.current;
  }, [authLoading, isAuthenticated, guestOptOut, guestToken]);

  const getActorContext = useCallback(
    (tokenOverride) => ({
      isAuthenticated,
      personalizationEnabled,
      guestToken: tokenOverride !== undefined ? tokenOverride : guestToken,
    }),
    [isAuthenticated, personalizationEnabled, guestToken]
  );

  const trackEvent = useCallback(
    async (payload) => {
      try {
        if (authLoading) return { recorded: false, reason: 'auth_loading' };
        if (!personalizationEnabled) return { recorded: false, reason: 'disabled' };
        if (!payload?.eventType) return { recorded: false };

        // Deduplicate rapid repeated view events in-memory (guards StrictMode double-mounts)
        if (payload.eventType === 'view' && payload.productId) {
          const dedupeKey = `${activeUserId || 'guest'}:view:${payload.productId}`;
          const lastTs = recentViewCacheRef.current.get(dedupeKey) || 0;
          if (Date.now() - lastTs < 10 * 1000) {
            return { recorded: false, deduplicated: true };
          }
          recentViewCacheRef.current.set(dedupeKey, Date.now());
        }

        const startEpoch = actorEpochRef.current;
        let activeToken = guestToken;
        if (!isAuthenticated && !activeToken) {
          activeToken = await ensureGuestToken();
          if (actorEpochRef.current !== startEpoch || !activeToken) {
            return { recorded: false, reason: 'actor_changed_or_no_session' };
          }
        }

        const res = await recommendationService.trackInteraction(
          payload,
          getActorContext(activeToken)
        );
        if (actorEpochRef.current !== startEpoch) {
          return { recorded: false, reason: 'actor_changed' };
        }
        if (res?.recorded) {
          bumpRevision();
        }
        return res;
      } catch {
        return { recorded: false };
      }
    },
    [
      authLoading,
      personalizationEnabled,
      activeUserId,
      isAuthenticated,
      guestToken,
      ensureGuestToken,
      getActorContext,
      bumpRevision,
    ]
  );

  const clearHistory = useCallback(async () => {
    actorEpochRef.current += 1;
    const actor = getActorContext();
    if (!isAuthenticated && !actor.guestToken) {
      recentViewCacheRef.current.clear();
      bumpRevision();
      return { success: true, deletedCount: 0 };
    }

    const res = await recommendationService.clearHistory(actor);
    if (!res?.success) throw new Error('History clear not confirmed');
    if (isAuthenticated && localStorage.getItem('shopsphere_token') !== accountToken) return res;
    if (!isAuthenticated) {
      writeStoredGuestToken(null);
      setGuestToken(null);
    }
    recentViewCacheRef.current.clear();
    bumpRevision();
    return res;
  }, [getActorContext, isAuthenticated, accountToken, bumpRevision]);

  const setPersonalizationEnabled = useCallback(
    async (enabled) => {
      const next = Boolean(enabled);
      if (isAuthenticated) {
        try {
          const res = await recommendationService.updatePreferences(next);
          if (!res?.success || typeof res.preferences?.personalizationEnabled !== 'boolean') throw new Error('Preference not confirmed');
          if (localStorage.getItem('shopsphere_token') === accountToken) {
            setAccountPreference({ token:accountToken, status:'ready', enabled:res.preferences.personalizationEnabled });
            recentViewCacheRef.current.clear();
            bumpRevision();
          }
          return res;
        } catch (error) {
          if (localStorage.getItem('shopsphere_token') === accountToken) setAccountPreference({ token:accountToken, status:'error' });
          throw error;
        }
      }

      // Guest toggle: when opting out, wipe any existing guest history immediately
      if (!next && guestToken) {
        try {
          await recommendationService.clearHistory({
            isAuthenticated: false,
            personalizationEnabled: true,
            guestToken,
          });
        } catch {
          // Local opt-out still takes effect immediately
        }
        writeStoredGuestToken(null);
        setGuestToken(null);
      }

      writeGuestOptOut(!next);
      setGuestOptOut(!next);
      recentViewCacheRef.current.clear();
      bumpRevision();
      return { success: true, preferences: { personalizationEnabled: next } };
    },
    [isAuthenticated, accountToken, guestToken, bumpRevision]
  );

  const value = {
    guestToken,
    personalizationEnabled,
    prefsLoading,
    prefsError,
    refreshPreferences,
    revision,
    getActorContext,
    trackEvent,
    clearHistory,
    setPersonalizationEnabled,
  };

  return (
    <RecommendationContext.Provider value={value}>
      {children}
    </RecommendationContext.Provider>
  );
}

export function useRecommendations() {
  const ctx = useContext(RecommendationContext);
  if (!ctx) {
    throw new Error('useRecommendations must be used within a RecommendationProvider');
  }
  return ctx;
}

export function useOptionalRecommendations() {
  return useContext(RecommendationContext);
}

export default RecommendationContext;
