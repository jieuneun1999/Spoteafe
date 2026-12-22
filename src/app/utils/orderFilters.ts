export const isBlockedQueueOrder = (value: { id?: string; orderNumber?: string } | null | undefined) => {
  const normalizedId = String(value?.id ?? '').trim().toLowerCase();
  const normalizedOrderNumber = String(value?.orderNumber ?? '').trim().toLowerCase();

  return (
    normalizedId === 'aura-2762' ||
    normalizedOrderNumber === 'aura-2762' ||
    normalizedId.startsWith('log-check-') ||
    normalizedOrderNumber.startsWith('check-')
  );
};