import {
  doc,
  getFirestore,
  onSnapshot,
  runTransaction,
} from "@firebase/firestore";
import { firebaseApp } from "../firebase.js";

const userDataReference = (uid) =>
  doc(getFirestore(firebaseApp), "users", uid, "appData", "current");

export function subscribeToFirestoreUserData(uid, onData, onError) {
  return onSnapshot(
    userDataReference(uid),
    (snapshot) => onData(snapshot.exists() ? snapshot.data() : null),
    onError,
  );
}

export function saveFirestoreUserData(uid, data, expectedRevision) {
  const reference = userDataReference(uid);
  return runTransaction(getFirestore(firebaseApp), async (transaction) => {
    const snapshot = await transaction.get(reference);
    const currentRevision = snapshot.exists()
      ? snapshot.get("syncRevision") || null
      : null;

    if (currentRevision !== expectedRevision) {
      const error = new Error(
        "Cloud data changed on another device. Choose which copy to keep before syncing.",
      );
      error.code = "sync-conflict";
      error.remoteData = snapshot.exists() ? snapshot.data() : null;
      error.remoteRevision = currentRevision;
      throw error;
    }

    const nextRevision =
      globalThis.crypto?.randomUUID?.() ||
      `${Date.now()}-${Math.random().toString(36).slice(2)}`;
    transaction.set(reference, { ...data, syncRevision: nextRevision });
    return nextRevision;
  });
}
