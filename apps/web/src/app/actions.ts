'use server';

import { withoutKidsLocked } from '../lib/playback-lock';
import { cookies } from 'next/headers';
import {
  getAccount,
  getAuth,
  getCatalog,
  getLibrary,
  getProfiles,
  type AuthResult,
  type ListKind,
  type CodeResult,
  type PlaybackSettings,
  type ProfileInput,
  type SignUpResult,
  type TwoStepResult,
  type Suggestion,
  type ViewerContext,
} from '../lib/data';
import { guestContext } from '../lib/data/types';
import { currentAccountId, getSession, sessionCookieNames } from '../lib/session';
import { ACCOUNT_HINT_COOKIE } from '../lib/profiles/picker-cache';
import {
  ALWAYS_ASK_COOKIE,
  ALWAYS_ASK_MAX_AGE,
  alwaysAskFromCookie,
} from '../lib/profiles/always-ask';
import { currentGuestAudience, guestCookiesSecure } from '../server/guest/guest-view';
import { setGuestAudience } from '../server/guest/set-guest-audience';
import { realDataEnabled } from '../server/data/mode';
import { cookieProfileIo } from '../server/data/profile-io';

/**
 * Server actions for the viewer UI. Each one resolves the signed in profile itself and only calls the
 * data interfaces in lib/data, so swapping fixtures for real services needs no change here.
 */

async function context() {
  const session = await getSession();
  if (!session?.profile) throw new Error('No profile selected');
  return {
    session,
    ctx: {
      accountId: session.accountId,
      profileId: session.profile.id,
      audience: session.profile.kids ? ('kids' as const) : ('adult' as const),
    },
  };
}

/**
 * For the public pages (Home, Browse, lists, Search): a visitor without an account reads the catalog as a guest
 * with the device audience, the same as the first page they loaded (M40-S01). Personal actions use `context`.
 */
async function catalogContext(): Promise<ViewerContext> {
  if (await getSession()) return (await context()).ctx;
  return guestContext(await currentGuestAudience());
}

const cookieOptions = { path: '/', httpOnly: true, sameSite: 'lax' as const };

// ---- Auth ----

export async function signInAction(input: {
  email: string;
  password: string;
  next?: string;
}): Promise<AuthResult> {
  const result = await getAuth().signIn(input);
  if (!result.ok) return result;
  const jar = await cookies();
  jar.delete(sessionCookieNames.fixture);
  await setAccountHint(jar);
  // M03-S11: a device set to always ask forgets the remembered profile so the picker shows.
  if (alwaysAskFromCookie(jar.get(ALWAYS_ASK_COOKIE)?.value)) {
    jar.delete(sessionCookieNames.profile);
    if (realDataEnabled()) await cookieProfileIo().clearActive();
    else jar.set(sessionCookieNames.fixture, 'noprofile', cookieOptions);
  }
  return result;
}

/**
 * Tells the browser which account just signed in (M03-S13), so the profile picker's cached tiles are only drawn for
 * that account. The id is not a secret. When it cannot be read the hint is dropped and no cache is drawn early.
 */
async function setAccountHint(jar: Awaited<ReturnType<typeof cookies>>) {
  try {
    jar.set(ACCOUNT_HINT_COOKIE, await currentAccountId(), {
      path: '/',
      sameSite: 'lax',
      maxAge: ALWAYS_ASK_MAX_AGE,
    });
  } catch {
    jar.delete(ACCOUNT_HINT_COOKIE);
  }
}

/** Turns "Always ask who is watching" on or off for this device (M03-S11). */
export async function setAlwaysAskAction(on: boolean): Promise<void> {
  await currentAccountId();
  const jar = await cookies();
  if (on) jar.set(ALWAYS_ASK_COOKIE, '1', { ...cookieOptions, maxAge: ALWAYS_ASK_MAX_AGE });
  else jar.delete(ALWAYS_ASK_COOKIE);
}

export async function signUpAction(input: {
  email: string;
  password: string;
  inviteCode?: string;
}): Promise<SignUpResult> {
  return getAuth().signUp(input);
}

export async function verifyEmailAction(input: { code: string }): Promise<CodeResult> {
  const result = await getAuth().verifyEmail(input);
  if (result.ok) (await cookies()).delete(sessionCookieNames.fixture);
  return result;
}

/** Finishes a viewer sign in with an authenticator code (M49-S02). Sets the same cookies as a password sign in. */
export async function verifyTwoStepAction(input: {
  code: string;
  next?: string;
}): Promise<TwoStepResult> {
  return finishTwoStep(await getAuth().verifyTwoStep(input));
}

export async function verifyRecoveryAction(input: {
  code: string;
  next?: string;
}): Promise<TwoStepResult> {
  return finishTwoStep(await getAuth().verifyRecovery(input));
}

async function finishTwoStep(result: TwoStepResult): Promise<TwoStepResult> {
  if (!result.ok) return result;
  const jar = await cookies();
  jar.delete(sessionCookieNames.fixture);
  await setAccountHint(jar);
  if (alwaysAskFromCookie(jar.get(ALWAYS_ASK_COOKIE)?.value)) {
    jar.delete(sessionCookieNames.profile);
    if (realDataEnabled()) await cookieProfileIo().clearActive();
    else jar.set(sessionCookieNames.fixture, 'noprofile', cookieOptions);
  }
  return result;
}

export async function resendCodeAction() {
  return getAuth().resendCode();
}

export async function requestResetAction(input: { email: string }) {
  return getAuth().requestPasswordReset(input);
}

export async function resetPasswordAction(input: { token: string; password: string }) {
  return getAuth().resetPassword(input);
}

export async function signOutAction() {
  await getAuth().signOut();
  const jar = await cookies();
  jar.set(sessionCookieNames.fixture, 'out', cookieOptions);
  jar.delete(sessionCookieNames.profile);
  jar.delete(ACCOUNT_HINT_COOKIE);
  if (realDataEnabled()) await cookieProfileIo().clearActive();
}

/** Kids mode for a device with no account (M40-S09). No session is needed and nothing personal is stored. */
export async function setGuestAudienceAction(kids: boolean): Promise<void> {
  setGuestAudience(await cookies(), kids === true, guestCookiesSecure());
}

// ---- Profiles ----

/** Makes a profile the active one. Real data sets the signed cookie itself, fixtures use the plain one. */
async function activate(accountId: string, profileId: string, proof?: SelectProof) {
  const result = await getProfiles().select(accountId, profileId, proof);
  if (result.ok && !realDataEnabled())
    (await cookies()).set(sessionCookieNames.profile, profileId, cookieOptions);
  if (result.ok) {
    // A device left on a kids profile stays in Kids mode after sign out (M40-S09).
    const chosen = (await getProfiles().list(accountId)).find((p) => p.id === profileId);
    if (chosen?.kids) setGuestAudience(await cookies(), true, guestCookiesSecure());
  }
  return result;
}

type SelectProof = { pin?: string; password?: string };

/** A PIN profile answers `pin_required` until the PIN or the account password is given. The server counts tries. */
export async function selectProfileAction(profileId: string, proof?: SelectProof) {
  return activate(await currentAccountId(), profileId, proof);
}

export async function createProfileAction(input: ProfileInput) {
  return getProfiles().create(await currentAccountId(), input);
}

export async function updateProfileAction(
  id: string,
  input: Partial<ProfileInput> & { password?: string },
) {
  if (input.password) {
    const check = await getAuth().checkPassword(input.password);
    if (!check.ok) return { ok: false as const, reason: 'password_required' as const };
  }
  return getProfiles().update(await currentAccountId(), id, input);
}

export async function deleteProfileAction(id: string) {
  const result = await getProfiles().remove(await currentAccountId(), id);
  if (result.ok) {
    const jar = await cookies();
    if (jar.get(sessionCookieNames.profile)?.value === id) jar.delete(sessionCookieNames.profile);
  }
  return result;
}

export async function checkKidsPasswordAction(password: string) {
  const result = await getAuth().checkPassword(password);
  if (result.ok) {
    setGuestAudience(await cookies(), false, guestCookiesSecure());
    if (realDataEnabled()) await cookieProfileIo().clearLock();
    const accountId = await currentAccountId();
    // Prefer a grown-up profile without a PIN. When every one has a PIN, leave the kids profile and show the
    // picker, which asks for it (M03-S12). The server refuses a PIN profile without proof either way.
    const adult = (await getProfiles().list(accountId)).find((p) => !p.kids && !p.hasPin);
    if (adult) {
      await activate(accountId, adult.id);
    } else if (realDataEnabled()) {
      await cookieProfileIo().clearActive();
    }
  }
  return result;
}

// ---- Library ----

export async function toggleListAction(itemKey: string, add: boolean) {
  const { ctx } = await context();
  if (add) await getLibrary().addToList(ctx, itemKey);
  else await getLibrary().removeFromList(ctx, itemKey);
}

export async function addToListAction(itemKey: string) {
  return toggleListAction(itemKey, true);
}

export async function removeFromListAction(itemKey: string) {
  return toggleListAction(itemKey, false);
}

export async function loadMoreHomeRowsAction(cursor: string) {
  return getCatalog().homeRows(await catalogContext(), cursor);
}

/** Per row retry for the Home rows that load on the server (M05-S02). */
export async function reloadMyListRowAction() {
  const { ctx } = await context();
  return (await getLibrary().myList(ctx)).items.slice(0, 20);
}

export async function reloadContinueRowAction() {
  const { ctx } = await context();
  return getLibrary().continueWatching(ctx);
}

export async function loadMoreMyListAction(
  cursor: string,
  options?: { filter?: 'all' | 'started' | 'not_started'; sort?: 'newest' | 'oldest' | 'az' | 'za' },
) {
  const { ctx } = await context();
  return getLibrary().myList(ctx, cursor, {
    filter: options?.filter,
    sort: options?.sort,
  });
}

export async function removeContinueAction(videoId: string) {
  const { ctx } = await context();
  await getLibrary().removeFromContinue(ctx, videoId);
}

export async function restoreContinueAction(videoId: string) {
  const { ctx } = await context();
  await getLibrary().restoreContinue(ctx, videoId);
}

// ---- Catalog ----

export async function suggestAction(q: string): Promise<Suggestion[]> {
  return getCatalog().suggest(await catalogContext(), q);
}

export async function loadMoreBrowseAction(query: {
  categorySlug?: string;
  length?: 'any' | 'short' | 'medium' | 'long';
  sort?: 'newest' | 'shortest' | 'longest' | 'az';
  cursor?: string;
}) {
  return getCatalog().browse(await catalogContext(), query);
}

export async function loadMoreListAction(query: { list: ListKind; slug?: string; cursor: string }) {
  const page = await getCatalog().browseList(await catalogContext(), query);
  if (!page) throw new Error('List not found');
  return page;
}

export async function loadMoreSearchAction(q: string, cursor: string) {
  return getCatalog().search(await catalogContext(), q, cursor);
}

// ---- Account ----

/** The player saves one profile's speed, captions, data saver and autoplay choices here (M03-S09). */
export async function savePlayerPrefsAction(profileId: string, patch: Partial<PlaybackSettings>) {
  await getAccount().savePlayback(profileId, patch);
}

/** One time move of choices an older version kept in this browser. The server applies it once per profile. */
export async function migrateDevicePrefsAction(profileId: string, legacy: Record<string, unknown>) {
  return getAccount().migrateDevicePlayback(profileId, legacy);
}

export async function savePlaybackAction(patch: Partial<PlaybackSettings>) {
  const { ctx } = await context();
  return getAccount().savePlayback(
    ctx.profileId,
    withoutKidsLocked(patch, ctx.audience === 'kids'),
  );
}

export async function changePasswordAction(input: { current: string; next: string }) {
  return getAccount().changePassword(await currentAccountId(), input);
}

export async function updateNameAction(input: { name: string }) {
  return getAccount().updateName(await currentAccountId(), input.name);
}

export async function requestEmailChangeAction(input: { newEmail: string; password: string }) {
  return getAccount().requestEmailChange(await currentAccountId(), input);
}

export async function confirmEmailChangeAction(input: { code: string }) {
  return getAccount().confirmEmailChange(await currentAccountId(), input);
}

export async function twoFactorStateAction() {
  return getAccount().twoFactor(await currentAccountId());
}

export async function beginTwoFactorAction() {
  return getAccount().beginTwoFactor(await currentAccountId());
}

export async function confirmTwoFactorAction(input: { code: string }) {
  return getAccount().confirmTwoFactor(await currentAccountId(), input);
}

export async function disableTwoFactorAction(input: { password: string; code: string }) {
  return getAccount().disableTwoFactor(await currentAccountId(), input);
}

export async function regenerateRecoveryAction(input: { password: string }) {
  return getAccount().regenerateRecoveryCodes(await currentAccountId(), input);
}

// ---- Viewing activity (M49-S09, S10) ----

/** Activity is an adults only screen: a Kids profile in use cannot reach any of these (D-L10-08). */
async function activityContext(profileId: string) {
  const { session } = await context();
  if (session.profile?.kids) throw new Error('Adults only');
  return { accountId: session.accountId, profileId, audience: 'adult' as const };
}

export async function loadActivityAction(profileId: string, cursor?: string) {
  return getLibrary().activity(await activityContext(profileId), cursor);
}

export async function removeActivityAction(profileId: string, videoId: string) {
  await getLibrary().removeActivity(await activityContext(profileId), videoId);
}

export async function restoreActivityAction(profileId: string, videoId: string) {
  await getLibrary().restoreContinue(await activityContext(profileId), videoId);
}

export async function clearActivityAction(profileId: string) {
  return getLibrary().clearActivity(await activityContext(profileId));
}

export async function revokeDeviceAction(id: string) {
  await getAccount().revokeDevice(await currentAccountId(), id);
}

export async function revokeOtherDevicesAction() {
  return getAccount().revokeOtherDevices(await currentAccountId());
}

/** M49-S12. On success every session is gone, this browser included, so the profile cookies go too. */
export async function signOutEverywhereAction(password: string) {
  const result = await getAccount().signOutEverywhere(await currentAccountId(), password);
  if (result.ok) {
    const jar = await cookies();
    jar.set(sessionCookieNames.fixture, 'out', cookieOptions);
    jar.delete(sessionCookieNames.profile);
    jar.delete(ACCOUNT_HINT_COOKIE);
    if (realDataEnabled()) await cookieProfileIo().clearActive();
  }
  return result;
}

export async function requestExportAction(input: { password: string }) {
  return getAccount().requestExport(await currentAccountId(), input);
}

export async function cancelDeletionAction() {
  return getAccount().cancelDeletion(await currentAccountId());
}

export async function deleteAccountAction(input: { password: string; confirm: string }) {
  return getAccount().deleteAccount(await currentAccountId(), input);
}
