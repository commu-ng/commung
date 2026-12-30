// The shop (commung's shop.service): currencies, balances, items, inventory
// and the transaction log. Every change happens in the calling mutation's
// one transaction, and checks before it writes, so a refused purchase or
// grant writes nothing: balances and quantities never go below zero, and a
// unique item is held once. Rows answer in commung's shapes (camelCase, as
// its API passed its rows through).
import { bool, type Ctx, iso, list, type MutationCtx, uuidv7 } from "./core.js";

export const CURRENCY_NAME_MAX = 50;
export const NAME_MAX = 100;
export const DESC_MAX = 1000;
export const REASON_MAX = 500;
export const MAX_AMOUNT = 1_000_000_000;

export type GrantSource =
  | "owner_grant"
  | "bot_grant"
  | "post_reward"
  | "refund";

/**
 * A refusal from the shop, which slash commands answer with as their reply
 * and mutations turn into ctx.fail (`failShop`).
 */
export class ShopError extends Error {
  code: "INVALID_REQUEST" | "NOT_FOUND" | "CONFLICT";
  reason: string;
  constructor(code: ShopError["code"], message: string, reason: string) {
    super(message);
    this.code = code;
    this.reason = reason;
  }
}

/** Runs `fn`, turning a ShopError into the call's refusal. */
export async function failShop<T>(ctx: Ctx, fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (error) {
    if (error instanceof ShopError)
      ctx.fail(error.code, error.message, { reason: error.reason });
    throw error;
  }
}

const invalid = (message: string, reason = "invalid") =>
  new ShopError("INVALID_REQUEST", message, reason);

// ---------- Rows ----------

interface CurrencyRow {
  id: string;
  name: string;
  description: string | null;
  is_default: number;
  created_at: number;
  updated_at: number;
  deleted_at: number | null;
}

export const currencyJson = (row: CurrencyRow) => ({
  id: row.id,
  name: row.name,
  description: row.description,
  isDefault: bool(row.is_default),
  createdAt: iso(row.created_at),
  updatedAt: iso(row.updated_at),
  deletedAt: iso(row.deleted_at),
});
export type Currency = ReturnType<typeof currencyJson>;

interface ItemRow {
  id: string;
  name: string;
  description: string | null;
  price_amount: number;
  currency_id: string;
  consumable: number;
  is_unique: number;
  created_at: number;
  updated_at: number;
  deleted_at: number | null;
  currency_name?: string;
}

export const itemJson = (row: ItemRow) => ({
  id: row.id,
  name: row.name,
  description: row.description,
  priceAmount: row.price_amount,
  currencyId: row.currency_id,
  consumable: bool(row.consumable),
  isUnique: bool(row.is_unique),
  createdAt: iso(row.created_at),
  updatedAt: iso(row.updated_at),
  ...(row.currency_name === undefined
    ? {}
    : { currencyName: row.currency_name }),
});
export type Item = ReturnType<typeof itemJson>;

// ---------- Currencies ----------

export async function listCurrencies(ctx: Ctx): Promise<Currency[]> {
  const { rows } = await ctx.sql<CurrencyRow>`
    SELECT * FROM shop_currencies WHERE deleted_at IS NULL
    ORDER BY is_default DESC, name`;
  return rows.map(currencyJson);
}

export async function getCurrency(ctx: Ctx, currencyId: string) {
  const { rows } = await ctx.sql<CurrencyRow>`
    SELECT * FROM shop_currencies WHERE id = ${currencyId} AND deleted_at IS NULL`;
  return rows[0] ? currencyJson(rows[0]) : null;
}

export async function getCurrencyByName(ctx: Ctx, name: string) {
  const { rows } = await ctx.sql<CurrencyRow>`
    SELECT * FROM shop_currencies
    WHERE lower(name) = ${name.toLowerCase()} AND deleted_at IS NULL`;
  return rows[0] ? currencyJson(rows[0]) : null;
}

export async function validateCurrencyExists(ctx: Ctx, currencyId: string) {
  const row = await getCurrency(ctx, currencyId);
  if (!row)
    throw new ShopError("NOT_FOUND", "통화를 찾을 수 없습니다", "not_found");
  return row;
}

function currencyName(value: string) {
  const name = value.trim();
  if (!name || name.length > CURRENCY_NAME_MAX)
    throw invalid(`통화 이름은 1~${CURRENCY_NAME_MAX}자여야 합니다`);
  return name;
}

async function currencyNameFree(ctx: Ctx, name: string, except: string | null) {
  const found = await getCurrencyByName(ctx, name);
  if (found && found.id !== except)
    throw new ShopError(
      "CONFLICT",
      `이미 있는 통화 이름입니다: ${name}`,
      "duplicate_entry",
    );
}

export async function createCurrency(
  ctx: MutationCtx,
  params: { name: string; description?: string | null; isDefault?: boolean },
) {
  const name = currencyName(params.name);
  if (params.description && params.description.length > 500)
    throw invalid("통화 설명은 500자 이하여야 합니다");
  await currencyNameFree(ctx, name, null);
  if (params.isDefault)
    await ctx.sql`
      UPDATE shop_currencies SET is_default = 0, updated_at = ${ctx.now}
      WHERE is_default = 1 AND deleted_at IS NULL`;
  const { rows } = await ctx.sql<CurrencyRow>`
    INSERT INTO shop_currencies (id, name, description, is_default, created_at, updated_at)
    VALUES (${uuidv7(ctx.now)}, ${name}, ${params.description ?? null}, ${params.isDefault ?? false}, ${ctx.now}, ${ctx.now})
    RETURNING *`;
  return currencyJson(rows[0]);
}

export async function updateCurrency(
  ctx: MutationCtx,
  currencyId: string,
  params: { name?: string; description?: string | null; isDefault?: boolean },
) {
  const current = await validateCurrencyExists(ctx, currencyId);
  const name =
    params.name === undefined ? current.name : currencyName(params.name);
  if (params.description && params.description.length > 500)
    throw invalid("통화 설명은 500자 이하여야 합니다");
  if (name.toLowerCase() !== current.name.toLowerCase())
    await currencyNameFree(ctx, name, currencyId);
  if (params.isDefault === true)
    await ctx.sql`
      UPDATE shop_currencies SET is_default = 0, updated_at = ${ctx.now}
      WHERE is_default = 1 AND id <> ${currencyId} AND deleted_at IS NULL`;
  const description =
    params.description === undefined ? current.description : params.description;
  const isDefault = params.isDefault ?? current.isDefault;
  const { rows } = await ctx.sql<CurrencyRow>`
    UPDATE shop_currencies SET name = ${name}, description = ${description},
      is_default = ${isDefault}, updated_at = ${ctx.now}
    WHERE id = ${currencyId} RETURNING *`;
  return currencyJson(rows[0]);
}

export async function deleteCurrency(ctx: MutationCtx, currencyId: string) {
  await validateCurrencyExists(ctx, currencyId);
  await ctx.sql`
    UPDATE shop_currencies SET deleted_at = ${ctx.now}, is_default = 0
    WHERE id = ${currencyId}`;
}

// ---------- Items ----------

export async function listItems(ctx: Ctx): Promise<Item[]> {
  const { rows } = await ctx.sql<ItemRow>`
    SELECT i.*, c.name AS currency_name FROM shop_items i
    JOIN shop_currencies c ON c.id = i.currency_id
    WHERE i.deleted_at IS NULL ORDER BY i.name`;
  return rows.map(itemJson);
}

export async function getItem(ctx: Ctx, itemId: string) {
  const { rows } = await ctx.sql<ItemRow>`
    SELECT * FROM shop_items WHERE id = ${itemId} AND deleted_at IS NULL`;
  return rows[0] ? itemJson(rows[0]) : null;
}

export async function getItemByName(ctx: Ctx, name: string) {
  const { rows } = await ctx.sql<ItemRow>`
    SELECT i.*, c.name AS currency_name FROM shop_items i
    LEFT JOIN shop_currencies c ON c.id = i.currency_id
    WHERE lower(i.name) = ${name.toLowerCase()} AND i.deleted_at IS NULL`;
  return rows[0]
    ? itemJson({ ...rows[0], currency_name: rows[0].currency_name ?? "" })
    : null;
}

export async function validateItemExists(ctx: Ctx, itemId: string) {
  const row = await getItem(ctx, itemId);
  if (!row)
    throw new ShopError("NOT_FOUND", "상품을 찾을 수 없습니다", "not_found");
  return row;
}

function itemName(value: string) {
  const name = value.trim();
  if (!name || name.length > NAME_MAX)
    throw invalid(`상품 이름은 1~${NAME_MAX}자여야 합니다`);
  return name;
}

function price(value: number) {
  if (!Number.isInteger(value) || value <= 0 || value > MAX_AMOUNT)
    throw invalid("가격은 1 이상의 정수여야 합니다");
  return value;
}

async function itemNameFree(ctx: Ctx, name: string, except: string | null) {
  const found = await getItemByName(ctx, name);
  if (found && found.id !== except)
    throw new ShopError(
      "CONFLICT",
      `이미 있는 상품 이름입니다: ${name}`,
      "duplicate_entry",
    );
}

export interface ItemParams {
  name?: string;
  description?: string | null;
  priceAmount?: number;
  currencyId?: string;
  consumable?: boolean;
  isUnique?: boolean;
}

export async function createItem(
  ctx: MutationCtx,
  params: ItemParams & {
    name: string;
    priceAmount: number;
    currencyId: string;
  },
) {
  const name = itemName(params.name);
  if (params.description && params.description.length > DESC_MAX)
    throw invalid(`상품 설명은 ${DESC_MAX}자 이하여야 합니다`);
  const amount = price(params.priceAmount);
  await validateCurrencyExists(ctx, params.currencyId);
  await itemNameFree(ctx, name, null);
  const { rows } = await ctx.sql<ItemRow>`
    INSERT INTO shop_items (id, name, description, price_amount, currency_id, consumable, is_unique, created_at, updated_at)
    VALUES (${uuidv7(ctx.now)}, ${name}, ${params.description ?? null}, ${amount}, ${params.currencyId},
      ${params.consumable ?? false}, ${params.isUnique ?? false}, ${ctx.now}, ${ctx.now})
    RETURNING *`;
  return itemJson(rows[0]);
}

export async function updateItem(
  ctx: MutationCtx,
  itemId: string,
  params: ItemParams,
) {
  const current = await validateItemExists(ctx, itemId);
  const name = params.name === undefined ? current.name : itemName(params.name);
  if (name.toLowerCase() !== current.name.toLowerCase())
    await itemNameFree(ctx, name, itemId);
  if (params.description && params.description.length > DESC_MAX)
    throw invalid(`상품 설명은 ${DESC_MAX}자 이하여야 합니다`);
  const amount =
    params.priceAmount === undefined
      ? current.priceAmount
      : price(params.priceAmount);
  if (params.currencyId !== undefined)
    await validateCurrencyExists(ctx, params.currencyId);
  const { rows } = await ctx.sql<ItemRow>`
    UPDATE shop_items SET name = ${name},
      description = ${params.description === undefined ? current.description : params.description},
      price_amount = ${amount},
      currency_id = ${params.currencyId ?? current.currencyId},
      consumable = ${params.consumable ?? current.consumable},
      is_unique = ${params.isUnique ?? current.isUnique},
      updated_at = ${ctx.now}
    WHERE id = ${itemId} RETURNING *`;
  return itemJson(rows[0]);
}

export async function deleteItem(ctx: MutationCtx, itemId: string) {
  await validateItemExists(ctx, itemId);
  await ctx.sql`UPDATE shop_items SET deleted_at = ${ctx.now} WHERE id = ${itemId}`;
}

// ---------- Balances and inventory ----------

export interface Balance {
  id: string;
  currencyId: string;
  currencyName: string;
  isDefault: boolean;
  amount: number;
  updatedAt: string | null;
}

export async function listBalances(
  ctx: Ctx,
  profileId: string,
): Promise<Balance[]> {
  const { rows } = await ctx.sql<{
    id: string;
    currency_id: string;
    currency_name: string;
    is_default: number;
    amount: number;
    updated_at: number;
  }>`
    SELECT b.id, b.currency_id, c.name AS currency_name, c.is_default, b.amount, b.updated_at
    FROM shop_balances b JOIN shop_currencies c ON c.id = b.currency_id
    WHERE b.profile_id = ${profileId} AND c.deleted_at IS NULL
    ORDER BY c.is_default DESC, c.name`;
  return rows.map((row) => ({
    id: row.id,
    currencyId: row.currency_id,
    currencyName: row.currency_name,
    isDefault: bool(row.is_default),
    amount: row.amount,
    updatedAt: iso(row.updated_at),
  }));
}

export interface InventoryEntry {
  id: string;
  itemId: string;
  itemName: string;
  itemDescription: string | null;
  consumable: boolean;
  isUnique: boolean;
  qty: number;
  grantedAt: string | null;
  updatedAt: string | null;
}

export async function listInventory(
  ctx: Ctx,
  profileId: string,
): Promise<InventoryEntry[]> {
  const { rows } = await ctx.sql<{
    id: string;
    item_id: string;
    item_name: string;
    item_description: string | null;
    consumable: number;
    is_unique: number;
    qty: number;
    granted_at: number;
    updated_at: number;
  }>`
    SELECT v.id, v.item_id, i.name AS item_name, i.description AS item_description,
      i.consumable, i.is_unique, v.qty, v.granted_at, v.updated_at
    FROM shop_inventory v JOIN shop_items i ON i.id = v.item_id
    WHERE v.profile_id = ${profileId} AND v.qty > 0 AND i.deleted_at IS NULL
    ORDER BY i.name`;
  return rows.map((row) => ({
    id: row.id,
    itemId: row.item_id,
    itemName: row.item_name,
    itemDescription: row.item_description,
    consumable: bool(row.consumable),
    isUnique: bool(row.is_unique),
    qty: row.qty,
    grantedAt: iso(row.granted_at),
    updatedAt: iso(row.updated_at),
  }));
}

// ---------- Changes ----------

function validateAmount(amount: number) {
  if (!Number.isInteger(amount) || amount <= 0 || amount > MAX_AMOUNT)
    throw invalid("수량은 1 이상의 정수여야 합니다");
}

function validateReason(reason: string | null | undefined) {
  if (reason && reason.length > REASON_MAX)
    throw invalid(`사유는 ${REASON_MAX}자 이하여야 합니다`);
}

async function profileExists(ctx: Ctx, profileId: string) {
  const { rows } = await ctx.sql<{ id: string }>`
    SELECT id FROM profiles WHERE id = ${profileId} AND deleted_at IS NULL`;
  if (!rows[0])
    throw new ShopError(
      "NOT_FOUND",
      "프로필을 찾을 수 없습니다",
      "profile_not_found",
    );
}

interface TransactionRecord {
  profileId: string;
  kind: string;
  source: string;
  currencyId?: string | null;
  currencyDelta?: number | null;
  itemId?: string | null;
  itemQtyDelta?: number | null;
  reason?: string | null;
  actor?: string | null;
}

async function record(ctx: MutationCtx, t: TransactionRecord) {
  await ctx.sql`
    INSERT INTO shop_transactions (id, profile_id, kind, source, currency_id, currency_delta, item_id, item_qty_delta, reason, actor_member, created_at)
    VALUES (${uuidv7(ctx.now)}, ${t.profileId}, ${t.kind}, ${t.source}, ${t.currencyId ?? null},
      ${t.currencyDelta ?? null}, ${t.itemId ?? null}, ${t.itemQtyDelta ?? null}, ${t.reason ?? null},
      ${t.actor ?? null}, ${ctx.now})`;
}

export interface GrantCurrencyParams {
  profileId: string;
  currencyId: string;
  amount: number;
  source: GrantSource;
  actor?: string | null;
  reason?: string | null;
}

export async function grantCurrency(ctx: MutationCtx, p: GrantCurrencyParams) {
  validateAmount(p.amount);
  validateReason(p.reason);
  await validateCurrencyExists(ctx, p.currencyId);
  await profileExists(ctx, p.profileId);
  await ctx.sql`
    INSERT INTO shop_balances (id, profile_id, currency_id, amount, updated_at)
    VALUES (${uuidv7(ctx.now)}, ${p.profileId}, ${p.currencyId}, ${p.amount}, ${ctx.now})
    ON CONFLICT (profile_id, currency_id) DO UPDATE
    SET amount = amount + excluded.amount, updated_at = excluded.updated_at`;
  await record(ctx, {
    profileId: p.profileId,
    kind: p.source === "refund" ? "currency_refund" : "currency_grant",
    source: p.source,
    currencyId: p.currencyId,
    currencyDelta: p.amount,
    reason: p.reason,
    actor: p.actor,
  });
}

/** Takes `amount` from a balance, or refuses without writing when it is short. */
async function charge(
  ctx: MutationCtx,
  profileId: string,
  currencyId: string,
  amount: number,
) {
  const { changes } = await ctx.sql`
    UPDATE shop_balances SET amount = amount - ${amount}, updated_at = ${ctx.now}
    WHERE profile_id = ${profileId} AND currency_id = ${currencyId} AND amount >= ${amount}`;
  if (!changes) throw invalid("잔액이 부족합니다", "insufficient_balance");
}

export async function chargeCurrency(
  ctx: MutationCtx,
  p: Omit<GrantCurrencyParams, "source"> & { source: "purchase" | "bot_grant" },
) {
  validateAmount(p.amount);
  validateReason(p.reason);
  await charge(ctx, p.profileId, p.currencyId, p.amount);
  await record(ctx, {
    profileId: p.profileId,
    kind: "currency_charge",
    source: p.source,
    currencyId: p.currencyId,
    currencyDelta: -p.amount,
    reason: p.reason,
    actor: p.actor,
  });
}

async function owns(ctx: Ctx, profileId: string, itemId: string) {
  const { rows } = await ctx.sql<{ qty: number }>`
    SELECT qty FROM shop_inventory WHERE profile_id = ${profileId} AND item_id = ${itemId}`;
  return (rows[0]?.qty ?? 0) > 0;
}

function alreadyOwned() {
  return new ShopError(
    "CONFLICT",
    "이미 보유 중인 상품입니다",
    "already_owned",
  );
}

async function addToInventory(
  ctx: MutationCtx,
  profileId: string,
  itemId: string,
  qty: number,
) {
  await ctx.sql`
    INSERT INTO shop_inventory (id, profile_id, item_id, qty, granted_at, updated_at)
    VALUES (${uuidv7(ctx.now)}, ${profileId}, ${itemId}, ${qty}, ${ctx.now}, ${ctx.now})
    ON CONFLICT (profile_id, item_id) DO UPDATE
    SET qty = qty + excluded.qty, updated_at = excluded.updated_at`;
}

export async function grantItem(
  ctx: MutationCtx,
  p: {
    profileId: string;
    itemId: string;
    qty?: number;
    source: GrantSource;
    actor?: string | null;
    reason?: string | null;
  },
) {
  const qty = p.qty ?? 1;
  validateAmount(qty);
  validateReason(p.reason);
  const item = await validateItemExists(ctx, p.itemId);
  await profileExists(ctx, p.profileId);
  if (item.isUnique && (await owns(ctx, p.profileId, p.itemId)))
    throw alreadyOwned();
  await addToInventory(ctx, p.profileId, p.itemId, qty);
  await record(ctx, {
    profileId: p.profileId,
    kind: "item_grant",
    source: p.source,
    itemId: p.itemId,
    itemQtyDelta: qty,
    reason: p.reason,
    actor: p.actor,
  });
}

/** Buys one of an item with its currency: charges, then adds it, or neither. */
export async function purchaseItem(
  ctx: MutationCtx,
  p: { profileId: string; itemId: string; actor?: string | null },
) {
  const item = await getItem(ctx, p.itemId);
  if (!item)
    throw new ShopError("NOT_FOUND", "상품을 찾을 수 없습니다", "not_found");
  if (item.isUnique && (await owns(ctx, p.profileId, p.itemId)))
    throw alreadyOwned();
  await charge(ctx, p.profileId, item.currencyId, item.priceAmount);
  await addToInventory(ctx, p.profileId, p.itemId, 1);
  await record(ctx, {
    profileId: p.profileId,
    kind: "item_purchase",
    source: "purchase",
    currencyId: item.currencyId,
    currencyDelta: -item.priceAmount,
    itemId: p.itemId,
    itemQtyDelta: 1,
    actor: p.actor,
  });
  return item;
}

export async function consumeItem(
  ctx: MutationCtx,
  p: {
    profileId: string;
    itemId: string;
    qty?: number;
    actor?: string | null;
    reason?: string | null;
  },
) {
  const qty = p.qty ?? 1;
  validateAmount(qty);
  validateReason(p.reason);
  const item = await validateItemExists(ctx, p.itemId);
  if (!item.consumable)
    throw invalid("소비할 수 없는 상품입니다", "not_consumable");
  const { changes } = await ctx.sql`
    UPDATE shop_inventory SET qty = qty - ${qty}, updated_at = ${ctx.now}
    WHERE profile_id = ${p.profileId} AND item_id = ${p.itemId} AND qty >= ${qty}`;
  if (!changes)
    throw invalid("보유 수량이 부족합니다", "insufficient_quantity");
  await record(ctx, {
    profileId: p.profileId,
    kind: "item_consume",
    source: "consume",
    itemId: p.itemId,
    itemQtyDelta: -qty,
    reason: p.reason,
    actor: p.actor,
  });
}

// ---------- The owner's adjustments, for many profiles at once ----------

/** An amount of a currency, or a quantity of an item. */
export type Adjustment =
  | { kind: "currency"; currencyId: string; amount: number }
  | { kind: "item"; itemId: string; qty: number };

interface AdjustmentParams {
  what: Adjustment;
  actor: string;
  reason: string | null;
}

/**
 * The profiles a grant to everyone reaches: activated, not deleted, and not
 * a bot's (the owner's bots or the one that answers slash commands).
 */
async function memberProfiles(ctx: Ctx) {
  // One row however many there are: a statement returns 1,000 at most.
  const { rows } = await ctx.sql<{ ids: string }>`
    SELECT json_group_array(p.id) AS ids FROM profiles p
    WHERE p.activated_at IS NOT NULL AND p.deleted_at IS NULL
      AND p.id NOT IN (SELECT profile_id FROM bots)
      AND p.id IS NOT (SELECT command_bot_profile_id FROM settings WHERE id = 1)`;
  return JSON.parse(rows[0]?.ids ?? "[]") as string[];
}

/** `profileIds`, or a refusal when one is not a live profile. */
async function liveProfiles(ctx: Ctx, profileIds: readonly string[]) {
  const { rows } = await ctx.sql<{ id: string }>`
    SELECT id FROM profiles WHERE deleted_at IS NULL
      AND id IN (SELECT value FROM json_each(${list(profileIds)}))`;
  if (rows.length !== new Set(profileIds).size)
    throw new ShopError(
      "NOT_FOUND",
      "프로필을 찾을 수 없습니다",
      "profile_not_found",
    );
  return rows.map((row) => row.id);
}

/** Each profile with a new row ID, for `json_each`: [[row ID, profile ID], …]. */
const withRowIds = (ctx: MutationCtx, profileIds: readonly string[]) =>
  JSON.stringify(profileIds.map((id) => [uuidv7(ctx.now), id]));

/** One transaction row per profile, so each one's history shows it. */
async function recordMany(
  ctx: MutationCtx,
  profileIds: readonly string[],
  t: Omit<TransactionRecord, "profileId">,
) {
  await ctx.sql`
    INSERT INTO shop_transactions (id, profile_id, kind, source, currency_id, currency_delta, item_id, item_qty_delta, reason, actor_member, created_at)
    SELECT value ->> 0, value ->> 1, ${t.kind}, ${t.source}, ${t.currencyId ?? null},
      ${t.currencyDelta ?? null}, ${t.itemId ?? null}, ${t.itemQtyDelta ?? null}, ${t.reason ?? null},
      ${t.actor ?? null}, ${ctx.now}
    FROM json_each(${withRowIds(ctx, profileIds)})`;
}

/**
 * Grants currency or an item to `profileIds`, or to every member profile
 * when it is null, in a handful of statements however many there are.
 * A unique item goes only to those without one. Answers how many got it.
 */
export async function grantMany(
  ctx: MutationCtx,
  p: AdjustmentParams & { profileIds: readonly string[] | null },
): Promise<number> {
  const { what } = p;
  validateReason(p.reason);
  if (what.kind === "currency") {
    validateAmount(what.amount);
    await validateCurrencyExists(ctx, what.currencyId);
    const to = p.profileIds
      ? await liveProfiles(ctx, p.profileIds)
      : await memberProfiles(ctx);
    if (!to.length) return 0;
    await ctx.sql`
      INSERT INTO shop_balances (id, profile_id, currency_id, amount, updated_at)
      SELECT value ->> 0, value ->> 1, ${what.currencyId}, ${what.amount}, ${ctx.now}
      FROM json_each(${withRowIds(ctx, to)}) WHERE true
      ON CONFLICT (profile_id, currency_id) DO UPDATE
      SET amount = amount + excluded.amount, updated_at = excluded.updated_at`;
    await recordMany(ctx, to, {
      kind: "currency_grant",
      source: "owner_grant",
      currencyId: what.currencyId,
      currencyDelta: what.amount,
      reason: p.reason,
      actor: p.actor,
    });
    return to.length;
  }
  validateAmount(what.qty);
  const item = await validateItemExists(ctx, what.itemId);
  const qty = item.isUnique ? 1 : what.qty;
  let to = p.profileIds
    ? await liveProfiles(ctx, p.profileIds)
    : await memberProfiles(ctx);
  if (item.isUnique) {
    const { rows } = await ctx.sql<{ ids: string }>`
      SELECT json_group_array(value) AS ids FROM json_each(${list(to)})
      WHERE value NOT IN (
        SELECT profile_id FROM shop_inventory
        WHERE item_id = ${what.itemId} AND qty > 0)`;
    to = JSON.parse(rows[0]?.ids ?? "[]") as string[];
  }
  if (!to.length) return 0;
  await ctx.sql`
    INSERT INTO shop_inventory (id, profile_id, item_id, qty, granted_at, updated_at)
    SELECT value ->> 0, value ->> 1, ${what.itemId}, ${qty}, ${ctx.now}, ${ctx.now}
    FROM json_each(${withRowIds(ctx, to)}) WHERE true
    ON CONFLICT (profile_id, item_id) DO UPDATE
    SET qty = qty + excluded.qty, updated_at = excluded.updated_at`;
  await recordMany(ctx, to, {
    kind: "item_grant",
    source: "owner_grant",
    itemId: what.itemId,
    itemQtyDelta: qty,
    reason: p.reason,
    actor: p.actor,
  });
  return to.length;
}

/**
 * Takes currency or an item back from `profileIds` (a mistaken grant, a
 * game lost): from all of them, or from none when one holds too little,
 * whom the refusal names. Answers how many it took from.
 */
export async function revokeMany(
  ctx: MutationCtx,
  p: AdjustmentParams & { profileIds: readonly string[] },
): Promise<number> {
  const { what } = p;
  validateReason(p.reason);
  const currency = what.kind === "currency";
  const amount = currency ? what.amount : what.qty;
  validateAmount(amount);
  if (currency) await validateCurrencyExists(ctx, what.currencyId);
  else await validateItemExists(ctx, what.itemId);
  const from = await liveProfiles(ctx, p.profileIds);
  const [table, column, thing, thingId] = currency
    ? ["shop_balances", "amount", "currency_id", what.currencyId]
    : ["shop_inventory", "qty", "item_id", what.itemId];
  const { rows: short } = await ctx.sql<{ username: string }>(
    `SELECT p.username FROM profiles p
     LEFT JOIN ${table} h ON h.profile_id = p.id AND h.${thing} = ?
     WHERE p.id IN (SELECT value FROM json_each(?))
       AND coalesce(h.${column}, 0) < ?
     ORDER BY p.username`,
    [thingId, list(from), amount],
  );
  if (short.length) {
    const names = short.slice(0, 5).map((row) => `@${row.username}`);
    if (short.length > 5) names.push(`외 ${short.length - 5}명`);
    throw invalid(
      `${currency ? "잔액이" : "보유 수량이"} 부족합니다: ${names.join(", ")}`,
      currency ? "insufficient_balance" : "insufficient_quantity",
    );
  }
  await ctx.sql(
    `UPDATE ${table} SET ${column} = ${column} - ?, updated_at = ?
     WHERE ${thing} = ? AND profile_id IN (SELECT value FROM json_each(?))`,
    [amount, ctx.now, thingId, list(from)],
  );
  await recordMany(ctx, from, {
    kind: currency ? "currency_charge" : "item_consume",
    source: "owner_grant",
    currencyId: currency ? what.currencyId : null,
    currencyDelta: currency ? -amount : null,
    itemId: currency ? null : what.itemId,
    itemQtyDelta: currency ? null : -amount,
    reason: p.reason,
    actor: p.actor,
  });
  return from.length;
}

// ---------- Transaction log ----------

export async function listTransactions(
  ctx: Ctx,
  options: {
    limit?: number;
    cursor?: string | null;
    profileId?: string | null;
  } = {},
) {
  const limit = Math.min(Math.max(options.limit ?? 50, 1), 200);
  const { rows } = await ctx.sql<{
    id: string;
    profile_id: string;
    profile_name: string | null;
    profile_username: string | null;
    kind: string;
    source: string;
    currency_id: string | null;
    currency_delta: number | null;
    item_id: string | null;
    item_qty_delta: number | null;
    reason: string | null;
    actor_member: string | null;
    created_at: number;
  }>(
    `SELECT t.*, p.name AS profile_name, p.username AS profile_username
     FROM shop_transactions t LEFT JOIN profiles p ON p.id = t.profile_id
     WHERE (? IS NULL OR t.profile_id = ?) AND (? IS NULL OR t.id < ?)
     ORDER BY t.id DESC LIMIT ?`,
    [
      options.profileId ?? null,
      options.profileId ?? null,
      options.cursor ?? null,
      options.cursor ?? null,
      limit + 1,
    ],
  );
  const hasMore = rows.length > limit;
  const page = hasMore ? rows.slice(0, limit) : rows;
  return {
    data: page.map((row) => ({
      id: row.id,
      profileId: row.profile_id,
      profileName: row.profile_name,
      profileUsername: row.profile_username,
      kind: row.kind,
      source: row.source,
      currencyId: row.currency_id,
      currencyDelta: row.currency_delta,
      itemId: row.item_id,
      itemQtyDelta: row.item_qty_delta,
      reason: row.reason,
      actorUserId: row.actor_member,
      createdAt: iso(row.created_at),
    })),
    nextCursor: hasMore ? (page[page.length - 1]?.id ?? null) : null,
    hasMore,
  };
}
