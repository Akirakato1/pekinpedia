// Optional provenance for a final inventory stored in verified completion order.
export function sameItemSet(first, second) {
  if (!Array.isArray(first) || !Array.isArray(second) || first.length !== second.length) return false;
  const sortedSecond = second.toSorted((a, b) => a - b);
  return first.toSorted((a, b) => a - b).every((id, index) => id === sortedSecond[index]);
}

export function itemOrderError(items, evidence, start, end) {
  const { itemOrderSource, itemOrderSeconds, itemOrderAt, matchSource } = evidence;
  if (itemOrderSource === undefined) {
    return itemOrderSeconds === undefined && itemOrderAt === undefined
      ? null : 'Item order timestamps require a declared order source.';
  }
  if (!Array.isArray(items) || !items.length) return 'Item order requires a nonempty final inventory.';
  const sequence = (times, minimum, maximum) => Array.isArray(times) && times.length === items.length &&
    times.every((time, index) => Number.isSafeInteger(time) && time >= minimum && time <= maximum &&
      (index === 0 || time >= times[index - 1]));
  if (itemOrderSource === 'match-timeline') {
    if (typeof matchSource !== 'string' || !URL.canParse(matchSource) || new URL(matchSource).protocol !== 'https:') {
      return 'Match-timeline item ordering requires the exact HTTPS match source.';
    }
    return itemOrderAt === undefined && sequence(itemOrderSeconds, 0, Infinity)
      ? null : 'Provide one chronological in-game completion second per final item.';
  }
  if (itemOrderSource === 'footage') {
    return sequence(itemOrderAt, start, end) && (itemOrderSeconds === undefined || sequence(itemOrderSeconds, 0, Infinity))
      ? null : 'Provide one chronological video checkpoint per final item within the game.';
  }
  return 'Unrecognized item order source.';
}
