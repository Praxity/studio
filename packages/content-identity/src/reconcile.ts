import {
	diceCounts,
	type LexicalProfile,
	lexicalProfile,
	lexicalTrigrams,
	normalizeText,
	serializeIdentity,
} from "./canonical.ts";
import type { CanonicalDescriptor, IdentityNode } from "./types.ts";

export interface PriorDescriptor {
	id: string;
	file: string;
	node: IdentityNode;
}
export const identityKey = (node: Pick<IdentityNode, "kind" | "type" | "canonical">) =>
	serializeIdentity([node.kind, node.type, node.canonical]);
const descriptorKey = (file: string, path: readonly number[] | null) =>
	`${file.length}:${file}:${path === null ? "null" : path.join("/")}`;
const parentKey = (d: CanonicalDescriptor) => descriptorKey(d.file, d.parentPath);

const DIRECT_PAIR_LIMIT = 256;
const CROSS_OWNER_MIN_LEXICAL = 0.96;
const SAME_OWNER_UNANCHORED_MIN_LEXICAL = 0.785;

function getProfile(cache: Map<string, LexicalProfile>, text: string): LexicalProfile {
	let profile = cache.get(text);
	if (!profile) {
		profile = lexicalProfile(text);
		cache.set(text, profile);
	}
	return profile;
}

interface MultisetPrefixIndex {
	minRatio: number;
	freq: Map<string, number>;
	postings: Map<string, { index: number; length: number }[]>;
}

function buildMultisetPrefixIndex(
	items: readonly { index: number; counts: ReadonlyMap<string, number>; length: number }[],
	theta: number,
): MultisetPrefixIndex {
	const minRatio = theta / (2 - theta);
	const freq = new Map<string, number>();
	for (const { counts } of items)
		for (const key of counts.keys()) freq.set(key, (freq.get(key) ?? 0) + 1);
	const postings = new Map<string, { index: number; length: number }[]>();
	for (const { index, counts, length } of items) {
		const need = Math.ceil(minRatio * length);
		const prefixBudget = length - need + 1;
		const ordered = [...counts].sort(
			([ka], [kb]) => (freq.get(ka) ?? 0) - (freq.get(kb) ?? 0) || (ka < kb ? -1 : ka > kb ? 1 : 0),
		);
		let covered = 0;
		for (const [key, count] of ordered) {
			let list = postings.get(key);
			if (!list) {
				list = [];
				postings.set(key, list);
			}
			list.push({ index, length });
			covered += count;
			if (covered >= prefixBudget) break;
		}
	}
	return { minRatio, freq, postings };
}

function probeMultisetPrefixIndex(
	index: MultisetPrefixIndex,
	counts: ReadonlyMap<string, number>,
	length: number,
	visit: (candidateIndex: number) => void,
): void {
	const need = Math.ceil(index.minRatio * length);
	const prefixBudget = length - need + 1;
	const ordered = [...counts].sort(
		([ka], [kb]) =>
			(index.freq.get(ka) ?? 0) - (index.freq.get(kb) ?? 0) || (ka < kb ? -1 : ka > kb ? 1 : 0),
	);
	const minOther = length * index.minRatio;
	const maxOther = length / index.minRatio;
	let covered = 0;
	for (const [key, count] of ordered) {
		const list = index.postings.get(key);
		if (list) {
			for (const entry of list) {
				if (entry.length >= minOther && entry.length <= maxOther) visit(entry.index);
			}
		}
		covered += count;
		if (covered >= prefixBudget) break;
	}
}

interface LexicalPrefixIndex {
	tokenIndex?: MultisetPrefixIndex;
	emptyTrigramIndex?: MultisetPrefixIndex;
}

function buildLexicalPrefixIndex(
	indices: readonly number[],
	profiles: readonly LexicalProfile[],
	minLexical: number,
): LexicalPrefixIndex {
	const theta = 2 * minLexical - 1 - 1e-9;
	const withTokens: { index: number; counts: ReadonlyMap<string, number>; length: number }[] = [];
	const emptyTokens: { index: number; counts: ReadonlyMap<string, number>; length: number }[] = [];
	for (const index of indices) {
		const profile = profiles[index];
		if (profile.tokens.length > 0)
			withTokens.push({ index, counts: profile.tokenCounts, length: profile.tokens.length });
		else {
			const tri = lexicalTrigrams(profile);
			emptyTokens.push({ index, counts: tri.counts, length: tri.length });
		}
	}
	return {
		tokenIndex: withTokens.length ? buildMultisetPrefixIndex(withTokens, theta) : undefined,
		emptyTrigramIndex: emptyTokens.length
			? buildMultisetPrefixIndex(emptyTokens, theta)
			: undefined,
	};
}

function probeLexicalPrefixIndex(
	index: LexicalPrefixIndex,
	profile: LexicalProfile,
	visit: (candidateIndex: number) => void,
): void {
	if (profile.tokens.length > 0) {
		if (index.tokenIndex)
			probeMultisetPrefixIndex(index.tokenIndex, profile.tokenCounts, profile.tokens.length, visit);
	} else if (index.emptyTrigramIndex) {
		const tri = lexicalTrigrams(profile);
		probeMultisetPrefixIndex(index.emptyTrigramIndex, tri.counts, tri.length, visit);
	}
}

function fragments<D, P>(
	donors: readonly D[],
	parts: readonly P[],
	donorText: (donor: D) => string,
	partText: (part: P) => string,
	donorType: (donor: D) => string,
	partType: (part: P) => string,
	partGroup: (part: P) => string | null,
	order: (part: P) => number,
	profiles: Map<string, LexicalProfile>,
): { donors: Set<D>; parts: Set<P> } {
	const blocked = { donors: new Set<D>(), parts: new Set<P>() };
	if (!donors.length || !parts.length) return blocked;
	const donorsByType = new Map<string, { donor: D; tokens: string[] }[]>();
	for (const donor of donors) {
		const tokens = getProfile(profiles, donorText(donor)).tokens;
		if (tokens.length < 2) continue;
		const type = donorType(donor);
		let list = donorsByType.get(type);
		if (!list) {
			list = [];
			donorsByType.set(type, list);
		}
		list.push({ donor, tokens });
	}
	if (!donorsByType.size) return blocked;
	const partsByType = new Map<
		string,
		{ part: P; tokens: string[]; group: string | null; order: number }[]
	>();
	for (const part of parts) {
		const type = partType(part);
		if (!donorsByType.has(type)) continue;
		const tokens = getProfile(profiles, partText(part)).tokens;
		if (!tokens.length) continue;
		let list = partsByType.get(type);
		if (!list) {
			list = [];
			partsByType.set(type, list);
		}
		list.push({ part, tokens, group: partGroup(part), order: order(part) });
	}
	for (const [type, typeParts] of partsByType) {
		const ordersByGroup = new Map<string | null, Set<number>>();
		for (const item of typeParts) {
			let orders = ordersByGroup.get(item.group);
			if (!orders) {
				orders = new Set<number>();
				ordersByGroup.set(item.group, orders);
			}
			orders.add(item.order);
		}
		const activeParts = typeParts.filter((item) => {
			const orders = ordersByGroup.get(item.group);
			return orders !== undefined && (orders.has(item.order - 1) || orders.has(item.order + 1));
		});
		if (activeParts.length < 2) continue;
		const typeDonors = donorsByType.get(type) ?? [];
		const donorFreq = new Map<string, number>();
		for (const { tokens } of typeDonors) {
			const seen = new Set(tokens);
			for (const token of seen) donorFreq.set(token, (donorFreq.get(token) ?? 0) + 1);
		}
		const byAnchor = new Map<
			string,
			{ part: P; tokens: string[]; group: string | null; order: number; offset: number }[]
		>();
		for (const item of activeParts) {
			let bestOffset = 0;
			let bestFreq = donorFreq.get(item.tokens[0]) ?? 0;
			for (let i = 1; i < item.tokens.length; i++) {
				const f = donorFreq.get(item.tokens[i]) ?? 0;
				if (f < bestFreq) {
					bestFreq = f;
					bestOffset = i;
					if (bestFreq === 0) break;
				}
			}
			if (bestFreq === 0) continue;
			const anchor = item.tokens[bestOffset];
			let list = byAnchor.get(anchor);
			if (!list) {
				list = [];
				byAnchor.set(anchor, list);
			}
			list.push({ ...item, offset: bestOffset });
		}
		if (!byAnchor.size) continue;
		for (const { donor, tokens: x } of typeDonors) {
			const chunks: { start: number; end: number; part: P; group: string | null; order: number }[] =
				[];
			for (let pos = 0; pos < x.length; pos++) {
				const candidates = byAnchor.get(x[pos]);
				if (!candidates) continue;
				for (const item of candidates) {
					const y = item.tokens;
					if (y.length >= x.length) continue;
					const start = pos - item.offset;
					if (start < 0 || start + y.length > x.length) continue;
					let ok = true;
					for (let j = 0; j < y.length; j++) {
						if (j !== item.offset && y[j] !== x[start + j]) {
							ok = false;
							break;
						}
					}
					if (ok)
						chunks.push({
							start,
							end: start + y.length,
							part: item.part,
							group: item.group,
							order: item.order,
						});
				}
			}
			if (chunks.length < 2) continue;
			chunks.sort((a, b) => a.start - b.start || a.end - b.end);
			const paths = new Map<string, Set<P> | null>();
			const visit = (index: number, coverage: number, direction: number): Set<P> | null => {
				const key = `${index}:${coverage}:${direction}`;
				if (paths.has(key)) return paths.get(key) ?? null;
				const last = chunks[index];
				let found =
					direction && last.end >= 0.95 * x.length && coverage >= 0.95 * x.length
						? new Set([last.part])
						: null;
				for (let j = index + 1; j < chunks.length; j++) {
					const next = chunks[j];
					if (
						last.end > next.start ||
						last.group !== next.group ||
						Math.abs(last.order - next.order) !== 1
					)
						continue;
					const step = Math.sign(next.order - last.order);
					if (direction && step !== direction) continue;
					const suffix = visit(j, coverage + next.end - next.start, step);
					if (!suffix) continue;
					found ??= new Set([last.part]);
					for (const part of suffix) found.add(part);
				}
				paths.set(key, found);
				return found;
			};
			for (let i = 0; i < chunks.length; i++) {
				const first = chunks[i];
				if (first.start >= 0.05 * x.length) continue;
				const matched = visit(i, first.end - first.start, 0);
				if (!matched) continue;
				blocked.donors.add(donor);
				for (const part of matched) blocked.parts.add(part);
			}
		}
	}
	return blocked;
}

interface ScoreEntry {
	a: PriorDescriptor;
	b: CanonicalDescriptor;
	lexical: number;
	score: number;
	owner: boolean;
}

interface TopTwo {
	first: ScoreEntry;
	second?: ScoreEntry;
}

function recordTopTwo(map: Map<object, TopTwo>, key: object, entry: ScoreEntry): void {
	const current = map.get(key);
	if (!current) {
		map.set(key, { first: entry });
		return;
	}
	if (entry.score > current.first.score) {
		current.second = current.first;
		current.first = entry;
	} else if (!current.second || entry.score > current.second.score) {
		current.second = entry;
	}
}

export function matchSimilar(
	old: readonly PriorDescriptor[],
	current: readonly CanonicalDescriptor[],
	bindings: ReadonlyMap<CanonicalDescriptor, string>,
	kind: IdentityNode["kind"],
	targets?: ReadonlySet<CanonicalDescriptor>,
	profiles = new Map<string, LexicalProfile>(),
): [CanonicalDescriptor, string][] {
	const used = new Set(bindings.values());
	const previous = old.filter((a) => a.node.kind === kind && !used.has(a.id));
	const next = current.filter((b) => b.kind === kind && !bindings.has(b) && b.valid);
	if (!previous.length || !next.length) return [];
	const parentKeyOf = new Map<CanonicalDescriptor, string>();
	for (const b of current) parentKeyOf.set(b, parentKey(b));
	const split = fragments(
		previous,
		next,
		(a) => a.node.matchText,
		(b) => b.matchText,
		(a) => a.node.type,
		(b) => b.type,
		(b) => parentKeyOf.get(b) ?? parentKey(b),
		(b) => b.order,
		profiles,
	);
	const merge = fragments(
		next,
		previous,
		(b) => b.matchText,
		(a) => a.node.matchText,
		(b) => b.type,
		(a) => a.node.type,
		(a) => a.node.parent,
		(a) => a.node.order,
		profiles,
	);
	const oldCounts = new Map<string, number>();
	const oldKeys = new Map<PriorDescriptor, string>();
	for (const a of old) {
		const key = identityKey(a.node);
		oldKeys.set(a, key);
		oldCounts.set(key, (oldCounts.get(key) ?? 0) + 1);
	}
	const newCounts = new Map<string, number>();
	const newKeys = new Map<CanonicalDescriptor, string>();
	for (const b of current) {
		const key = identityKey(b);
		newKeys.set(b, key);
		newCounts.set(key, (newCounts.get(key) ?? 0) + 1);
	}
	const eligiblePrevious = previous.filter(
		(a) =>
			!split.donors.has(a) &&
			!merge.parts.has(a) &&
			(oldCounts.get(oldKeys.get(a) ?? "") ?? 0) <= 1,
	);
	const eligibleNext = next.filter(
		(b) =>
			!split.parts.has(b) &&
			!merge.donors.has(b) &&
			(newCounts.get(newKeys.get(b) ?? "") ?? 0) <= 1,
	);
	if (!eligiblePrevious.length || !eligibleNext.length) return [];
	const owners = new Map<string, string | undefined>();
	for (const b of current) owners.set(descriptorKey(b.file, b.path), bindings.get(b));
	const oldSiblingsByParent = new Map<string | null, PriorDescriptor[]>();
	for (const x of old) {
		if (x.node.kind !== kind) continue;
		let list = oldSiblingsByParent.get(x.node.parent);
		if (!list) {
			list = [];
			oldSiblingsByParent.set(x.node.parent, list);
		}
		list.push(x);
	}
	const oldPosByDescriptor = new Map<
		PriorDescriptor,
		{ siblings: PriorDescriptor[]; index: number }
	>();
	const oldPosById = new Map<string, { siblings: PriorDescriptor[]; index: number }>();
	for (const siblings of oldSiblingsByParent.values()) {
		siblings.sort(
			(x, y) =>
				x.node.order - y.node.order ||
				x.node.span.start - y.node.span.start ||
				x.file.localeCompare(y.file) ||
				y.node.span.end - x.node.span.end ||
				x.node.canonical.localeCompare(y.node.canonical),
		);
		for (let i = 0; i < siblings.length; i++) {
			const pos = { siblings, index: i };
			oldPosByDescriptor.set(siblings[i], pos);
			oldPosById.set(siblings[i].id, pos);
		}
	}
	const newSiblingsByParent = new Map<string, CanonicalDescriptor[]>();
	for (const x of current) {
		if (x.kind !== kind) continue;
		const key = parentKeyOf.get(x) ?? parentKey(x);
		let list = newSiblingsByParent.get(key);
		if (!list) {
			list = [];
			newSiblingsByParent.set(key, list);
		}
		list.push(x);
	}
	const newPosByDescriptor = new Map<
		CanonicalDescriptor,
		{ siblings: CanonicalDescriptor[]; index: number }
	>();
	for (const siblings of newSiblingsByParent.values()) {
		siblings.sort((x, y) => x.order - y.order);
		for (let i = 0; i < siblings.length; i++)
			newPosByDescriptor.set(siblings[i], { siblings, index: i });
	}
	const useLabels = kind === "lesson" || kind === "page";
	const oldLabelCounts = new Map<string, number>();
	const newLabelCounts = new Map<string, number>();
	const oldNormalizedLabel = new Map<PriorDescriptor, string>();
	const newNormalizedLabel = new Map<CanonicalDescriptor, string>();
	const oldByUniqueLabel = new Map<string, PriorDescriptor>();
	if (useLabels) {
		for (const x of previous) {
			const label = normalizeText(x.node.label);
			oldNormalizedLabel.set(x, label);
			if (label) {
				oldLabelCounts.set(label, (oldLabelCounts.get(label) ?? 0) + 1);
				oldByUniqueLabel.set(label, x);
			}
		}
		for (const x of next) {
			const label = normalizeText(x.label);
			newNormalizedLabel.set(x, label);
			if (label) newLabelCounts.set(label, (newLabelCounts.get(label) ?? 0) + 1);
		}
	}
	const prevByType = new Map<string, PriorDescriptor[]>();
	for (const a of eligiblePrevious) {
		let list = prevByType.get(a.node.type);
		if (!list) {
			list = [];
			prevByType.set(a.node.type, list);
		}
		list.push(a);
	}
	const nextByType = new Map<string, CanonicalDescriptor[]>();
	for (const b of eligibleNext) {
		if (!prevByType.has(b.type)) continue;
		let list = nextByType.get(b.type);
		if (!list) {
			list = [];
			nextByType.set(b.type, list);
		}
		list.push(b);
	}
	const bestForB = new Map<object, TopTwo>();
	const bestForA = new Map<object, TopTwo>();
	for (const [type, nextOfType] of nextByType) {
		const prevOfType = prevByType.get(type);
		if (!prevOfType?.length) continue;
		const prevProfiles = prevOfType.map((a) => getProfile(profiles, a.node.matchText));
		const nextProfiles = nextOfType.map((b) => getProfile(profiles, b.matchText));
		const prevIndexOf = new Map<PriorDescriptor, number>();
		const prevByOwner = new Map<string, number[]>();
		for (let i = 0; i < prevOfType.length; i++) {
			const a = prevOfType[i];
			prevIndexOf.set(a, i);
			const ownerKey = kind === "lesson" ? a.file : a.node.parent;
			if (ownerKey !== null) {
				let list = prevByOwner.get(ownerKey);
				if (!list) {
					list = [];
					prevByOwner.set(ownerKey, list);
				}
				list.push(i);
			}
		}
		const directAll = prevOfType.length * nextOfType.length <= DIRECT_PAIR_LIMIT;
		const allIndices = directAll
			? undefined
			: Array.from({ length: prevOfType.length }, (_, i) => i);
		const crossOwnerIndex = allIndices
			? buildLexicalPrefixIndex(allIndices, prevProfiles, CROSS_OWNER_MIN_LEXICAL)
			: undefined;
		const nextCountByOwner = new Map<string, number>();
		if (!directAll) {
			for (const b of nextOfType) {
				const ownerKey =
					kind === "lesson" ? b.file : owners.get(parentKeyOf.get(b) ?? parentKey(b));
				if (ownerKey !== undefined)
					nextCountByOwner.set(ownerKey, (nextCountByOwner.get(ownerKey) ?? 0) + 1);
			}
		}
		const sameOwnerIndices = new Map<string, LexicalPrefixIndex>();
		const scoredStamp = new Int32Array(prevOfType.length);
		for (let bi = 0; bi < nextOfType.length; bi++) {
			const b = nextOfType[bi];
			const bProfile = nextProfiles[bi];
			const bPos = newPosByDescriptor.get(b);
			if (!bPos) continue;
			const newSiblings = bPos.siblings;
			const ni = bPos.index;
			const boundOwner =
				kind === "lesson" ? b.file : owners.get(parentKeyOf.get(b) ?? parentKey(b));
			const prevBoundId = ni > 0 ? bindings.get(newSiblings[ni - 1]) : undefined;
			const nextBoundId =
				ni + 1 < newSiblings.length ? bindings.get(newSiblings[ni + 1]) : undefined;
			const bLabel = useLabels ? (newNormalizedLabel.get(b) ?? "") : "";
			const bUniqueLabel = Boolean(bLabel && newLabelCounts.get(bLabel) === 1);
			const stamp = bi + 1;
			const evaluate = (ai: number) => {
				if (scoredStamp[ai] === stamp) return;
				scoredStamp[ai] = stamp;
				const a = prevOfType[ai];
				const aPos = oldPosByDescriptor.get(a);
				if (!aPos) return;
				const oldSiblings = aPos.siblings;
				const oi = aPos.index;
				const owner =
					kind === "lesson"
						? a.file === b.file
						: a.node.parent !== null && boundOwner === a.node.parent;
				let anchors = 0;
				if (owner && oi === 0 && ni === 0) anchors++;
				if (owner && oi + 1 === oldSiblings.length && ni + 1 === newSiblings.length) anchors++;
				if (oi > 0 && prevBoundId !== undefined && prevBoundId === oldSiblings[oi - 1].id)
					anchors++;
				if (
					oi + 1 < oldSiblings.length &&
					nextBoundId !== undefined &&
					nextBoundId === oldSiblings[oi + 1].id
				)
					anchors++;
				if (bUniqueLabel) {
					const aLabel = oldNormalizedLabel.get(a) ?? "";
					if (aLabel === bLabel && oldLabelCounts.get(aLabel) === 1) anchors = Math.max(anchors, 2);
				}
				const aProfile = prevProfiles[ai];
				const tokenDice = diceCounts(
					aProfile.tokenCounts,
					aProfile.tokens.length,
					bProfile.tokenCounts,
					bProfile.tokens.length,
				);
				const maxLexical = 0.5 * tokenDice + 0.5;
				let maxScore = (70 * maxLexical + 20 * Number(owner) + 10 * (anchors / 2)) / 100;
				if (!owner && maxLexical >= 0.96) maxScore = Math.max(maxScore, maxLexical);
				if (maxScore < 0.749) return;
				const aTrigrams = lexicalTrigrams(aProfile);
				const bTrigrams = lexicalTrigrams(bProfile);
				const l =
					0.5 * tokenDice +
					0.5 * diceCounts(aTrigrams.counts, aTrigrams.length, bTrigrams.counts, bTrigrams.length);
				let score = (70 * l + 20 * Number(owner) + 10 * (anchors / 2)) / 100;
				if (!owner && l >= 0.96) score = Math.max(score, l);
				const entry: ScoreEntry = { a, b, lexical: l, score, owner };
				recordTopTwo(bestForB, b, entry);
				recordTopTwo(bestForA, a, entry);
			};
			if (directAll) {
				for (let ai = 0; ai < prevOfType.length; ai++) evaluate(ai);
				continue;
			}
			const evaluateDescriptor = (candidate: PriorDescriptor | undefined) => {
				if (!candidate) return;
				const ai = prevIndexOf.get(candidate);
				if (ai !== undefined) evaluate(ai);
			};
			if (boundOwner !== undefined && kind !== "lesson") {
				const ownerOldSiblings = oldSiblingsByParent.get(boundOwner);
				if (ownerOldSiblings?.length) {
					if (ni === 0) evaluateDescriptor(ownerOldSiblings[0]);
					if (ni + 1 === newSiblings.length)
						evaluateDescriptor(ownerOldSiblings[ownerOldSiblings.length - 1]);
				}
			}
			if (prevBoundId !== undefined) {
				const pos = oldPosById.get(prevBoundId);
				if (pos && pos.index + 1 < pos.siblings.length)
					evaluateDescriptor(pos.siblings[pos.index + 1]);
			}
			if (nextBoundId !== undefined) {
				const pos = oldPosById.get(nextBoundId);
				if (pos && pos.index > 0) evaluateDescriptor(pos.siblings[pos.index - 1]);
			}
			if (bUniqueLabel && oldLabelCounts.get(bLabel) === 1)
				evaluateDescriptor(oldByUniqueLabel.get(bLabel));
			if (boundOwner !== undefined) {
				const samePrev = prevByOwner.get(boundOwner);
				if (samePrev?.length) {
					const sameNextCount = nextCountByOwner.get(boundOwner) ?? 1;
					if (samePrev.length * sameNextCount <= DIRECT_PAIR_LIMIT) {
						for (const ai of samePrev) evaluate(ai);
					} else {
						let ownerIndex = sameOwnerIndices.get(boundOwner);
						if (!ownerIndex) {
							ownerIndex = buildLexicalPrefixIndex(
								samePrev,
								prevProfiles,
								SAME_OWNER_UNANCHORED_MIN_LEXICAL,
							);
							sameOwnerIndices.set(boundOwner, ownerIndex);
						}
						probeLexicalPrefixIndex(ownerIndex, bProfile, evaluate);
					}
				}
			}
			if (crossOwnerIndex) probeLexicalPrefixIndex(crossOwnerIndex, bProfile, evaluate);
		}
	}
	const result: [CanonicalDescriptor, string][] = [];
	for (const b of eligibleNext) {
		if (targets && !targets.has(b)) continue;
		const topB = bestForB.get(b);
		const best = topB?.first;
		if (!best || best.score < 0.9 || best.lexical < 0.8 || (!best.owner && best.lexical < 0.96))
			continue;
		const maxOtherOld = topB.second ? topB.second.score : 0;
		const topA = bestForA.get(best.a);
		const maxOtherNew = !topA
			? 0
			: topA.first.b === b
				? (topA.second?.score ?? 0)
				: topA.first.score;
		if (
			best.score - maxOtherOld + Number.EPSILON < 0.15 ||
			best.score - maxOtherNew + Number.EPSILON < 0.15
		)
			continue;
		result.push([b, best.a.id]);
	}
	return result;
}
