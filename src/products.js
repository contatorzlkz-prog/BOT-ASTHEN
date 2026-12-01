function normalizeProductName(value) {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function isPermanentBackpackProduct(value, alternateName = '') {
  const candidates = value && typeof value === 'object'
    ? [value.productType, value.type, value.kitName, value.kitDisplayName, value.kit, value.productName, value.name, value.displayName]
    : [value, alternateName];

  return candidates.some(candidate => {
    const name = normalizeProductName(candidate);
    return name === 'mochila'
      || name === 'mochilas'
      || name === 'mochila permanente'
      || name === 'mochilas permanentes'
      || name === 'backpack'
      || name === 'permanent backpack';
  });
}
