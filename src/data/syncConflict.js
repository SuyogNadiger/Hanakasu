export function hasUnresolvedDataConflict(
  localData,
  remoteData,
  lastSyncedSerialized,
) {
  const localSerialized = JSON.stringify(localData);
  const remoteSerialized = JSON.stringify(remoteData);

  if (lastSyncedSerialized === null) {
    return Number(localData?.lastUpdated) > 0 && localSerialized !== remoteSerialized;
  }

  return (
    localSerialized !== lastSyncedSerialized &&
    remoteSerialized !== lastSyncedSerialized &&
    localSerialized !== remoteSerialized
  );
}
