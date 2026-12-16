export function matchesExactLineFilter(itemLine, selectedLine) {
  return selectedLine == null || itemLine === selectedLine;
}

export function matchesAnyExactLineFilter(itemLines, selectedLine) {
  if (selectedLine == null) return true;
  return Array.isArray(itemLines) && itemLines.some(line => line === selectedLine);
}
