function sortObjectKeys(value) {
  if (Array.isArray(value)) {
    return value.map(sortObjectKeys);
  }
  if (value && typeof value === "object") {
    return Object.keys(value)
      .sort()
      .reduce((sorted, key) => {
        sorted[key] = sortObjectKeys(value[key]);
        return sorted;
      }, {});
  }
  return value;
}

export function serializeSyncData(value) {
  return JSON.stringify(sortObjectKeys(value));
}

export function hasUnresolvedDataConflict(
  localData,
  remoteData,
  lastSyncedSerialized,
) {
  const localSerialized = serializeSyncData(localData);
  const remoteSerialized = serializeSyncData(remoteData);

  if (lastSyncedSerialized === null) {
    return Number(localData?.lastUpdated) > 0 && localSerialized !== remoteSerialized;
  }

  return (
    localSerialized !== lastSyncedSerialized &&
    remoteSerialized !== lastSyncedSerialized &&
    localSerialized !== remoteSerialized
  );
}
