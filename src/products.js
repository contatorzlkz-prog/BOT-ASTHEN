function normalizeProductName(value) {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\\u0300-\\u036f]/g, '')
    .toLowerCase()
    .replace(/[_-]+/g, ' ')
    .replace(/\\s+/g, ' ')
    .trim();
}

export function isPermanentBackpackProduct(value, alternateName = '') {
  const candidates = value && typeof value === 'object'
    ? [value.productType, value.type, value.kitName, value.kitDisplayName, value.kit, value.productName, value.name, value.displayName, value.id]
    : [value, alternateName];

  return candidates.some(candidate => {
    const name = normalizeProductName(candidate);
    return name === 'kit keep'
      || name === 'keep'
      || name === 'kitkeep'
      || name === 'mochila'
      || name === 'mochila permanente'
      || name === 'kit mochila'
      || name === 'kit mochila permanente'
      || name === 'backpack'
      || name === 'permanent backpack';
  });
}
