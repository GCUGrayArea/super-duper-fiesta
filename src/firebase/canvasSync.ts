import {
  doc,
  getDoc,
  setDoc,
  updateDoc,
  onSnapshot,
  Timestamp,
  DocumentSnapshot,
  Unsubscribe,
  serverTimestamp,
  collection,
  getDocs,
  writeBatch,
  deleteDoc,
} from 'firebase/firestore';
import { db } from './config';
import { debugLog, debugError } from '../utils/debug';
import { CanvasDocument, CanvasObject } from '../types/canvas';

/**
 * Phase 4: Real-Time Canvas Synchronization
 * 
 * New Firebase utilities for canvas persistence and multiplayer sync.
 * These functions work with Phase 3 CanvasObject types and support
 * the echo prevention system with lastModifiedBy tracking.
 */

// Canvas document reference helper
function getCanvasDocRef(canvasId: string) {
  return doc(db, 'canvases', canvasId);
}

// V2: Per-object subcollection helpers
function getObjectsCollectionRef(canvasId: string) {
  return collection(db, 'canvases', canvasId, 'objects');
}
function getObjectDocRef(canvasId: string, objectId: string) {
  return doc(db, 'canvases', canvasId, 'objects', objectId);
}

/**
 * Load canvas document from Firestore
 * @param canvasId - Canvas ID (e.g., "main" for MVP)
 * @returns Canvas document or null if not found
 */
export async function loadCanvas(canvasId: string): Promise<CanvasDocument | null> {
  try {
    debugLog('sync', 'loadCanvas', { canvasId });
    const docRef = getCanvasDocRef(canvasId);
    const docSnap: DocumentSnapshot = await getDoc(docRef);
    
    if (docSnap.exists()) {
      const data = docSnap.data();
      return {
        id: canvasId,
        objects: data.objects || [],
        lastUpdated: data.lastUpdated?.toMillis() || Date.now(),
        createdBy: data.createdBy || '',
        createdAt: data.createdAt?.toMillis() || Date.now(),
      } as CanvasDocument;
    }
    
    return null;
  } catch (error) {
    debugError('sync', 'Error loading canvas:', error);
    throw error;
  }
}

/**
 * Create new canvas document in Firestore
 * @param canvasId - Canvas ID (e.g., "main" for MVP)
 * @param createdBy - User ID who created the canvas
 * @returns Promise that resolves when canvas is created
 */
export async function createCanvas(
  canvasId: string,
  createdBy: string
): Promise<void> {
  try {
    debugLog('sync', 'createCanvas', { canvasId, createdBy });
    const docRef = getCanvasDocRef(canvasId);
    const now = Timestamp.now();
    
    const canvasData: Omit<CanvasDocument, 'id' | 'lastUpdated' | 'createdAt'> & {
      lastUpdated: Timestamp;
      createdAt: Timestamp;
    } = {
      objects: [],
      createdBy,
      lastUpdated: now,
      createdAt: now,
    };
    
    await setDoc(docRef, canvasData);
  } catch (error) {
    debugError('sync', 'Error creating canvas:', error);
    throw error;
  }
}

/**
 * Update canvas objects in Firestore
 * @param canvasId - Canvas ID
 * @param objects - New array of canvas objects
 * @param userId - ID of user making the update (for lastUpdated tracking)
 * @returns Promise that resolves when update is complete
 */
export async function updateCanvasObjects(
  canvasId: string,
  objects: CanvasObject[],
  _userId: string
): Promise<void> {
  try {
    debugLog('sync', 'updateCanvasObjects', { canvasId, count: objects.length });
    const docRef = getCanvasDocRef(canvasId);
    
    await updateDoc(docRef, {
      objects,
      lastUpdated: serverTimestamp(), // Use server timestamp for consistency
    });
  } catch (error) {
    debugError('sync', 'Error updating canvas objects:', error);
    throw error;
  }
}

/**
 * Add object to canvas in Firestore
 * @param canvasId - Canvas ID
 * @param newObject - New object to add
 * @param existingObjects - Current objects array (to avoid race conditions)
 * @returns Promise that resolves when object is added
 */
export async function addObjectToCanvas(
  canvasId: string,
  newObject: CanvasObject,
  _existingObjects: CanvasObject[]
): Promise<void> {
  try {
    debugLog('sync', 'addObjectToCanvas', { canvasId, id: newObject.id, type: newObject.type });
    // Read latest objects from Firestore to avoid stale writes
    const docRef = getCanvasDocRef(canvasId);
    const snap = await getDoc(docRef);
    const current = snap.exists() ? (snap.data().objects || []) as CanvasObject[] : [];
    const updatedObjects = [...current, newObject];
    await updateCanvasObjects(canvasId, updatedObjects, newObject.lastModifiedBy);
  } catch (error) {
    debugError('sync', 'Error adding object to canvas:', error);
    throw error;
  }
}

/**
 * Update specific object in canvas
 * @param canvasId - Canvas ID
 * @param objectId - ID of object to update
 * @param updates - Partial object updates
 * @param userId - ID of user making the update
 * @param existingObjects - Current objects array
 * @returns Promise that resolves when object is updated
 */
export async function updateObjectInCanvas(
  canvasId: string,
  objectId: string,
  updates: Partial<CanvasObject>,
  userId: string,
  _existingObjects: CanvasObject[]
): Promise<void> {
  try {
    debugLog('sync', 'updateObjectInCanvas', { canvasId, objectId, updatesKeys: Object.keys(updates) });
    // Read latest objects from Firestore to avoid stale writes
    const docRef = getCanvasDocRef(canvasId);
    const snap = await getDoc(docRef);
    const current = snap.exists() ? (snap.data().objects || []) as CanvasObject[] : [];
    const idx = current.findIndex(obj => obj.id === objectId);
    if (idx === -1) {
      throw new Error('Object not found');
    }
    const updatedObjects = current.map(obj => (
      obj.id === objectId
        ? ({
            ...obj,
            ...updates,
            updatedAt: Date.now(),
            lastModifiedBy: userId,
          } as CanvasObject)
        : obj
    ));
    await updateCanvasObjects(canvasId, updatedObjects, userId);
  } catch (error) {
    debugError('sync', 'Error updating object in canvas:', error);
    throw error;
  }
}

/**
 * Delete object from canvas
 * @param canvasId - Canvas ID
 * @param objectId - ID of object to delete
 * @param userId - ID of user making the deletion
 * @param existingObjects - Current objects array
 * @returns Promise that resolves when object is deleted
 */
export async function deleteObjectFromCanvas(
  canvasId: string,
  objectId: string,
  userId: string,
  _existingObjects: CanvasObject[]
): Promise<void> {
  try {
    debugLog('sync', 'deleteObjectFromCanvas', { canvasId, objectId });
    // Read latest objects from Firestore to avoid stale writes
    const docRef = getCanvasDocRef(canvasId);
    const snap = await getDoc(docRef);
    const current = snap.exists() ? (snap.data().objects || []) as CanvasObject[] : [];
    const updatedObjects = current.filter(obj => obj.id !== objectId);
    await updateCanvasObjects(canvasId, updatedObjects, userId);
  } catch (error) {
    debugError('sync', 'Error deleting object from canvas:', error);
    throw error;
  }
}

/**
 * Subscribe to real-time canvas updates
 * @param canvasId - Canvas ID to subscribe to
 * @param onUpdate - Callback fired when canvas updates
 * @param onError - Callback fired on subscription error
 * @returns Unsubscribe function
 */
export function subscribeToCanvas(
  canvasId: string,
  onUpdate: (canvas: CanvasDocument | null) => void,
  onError?: (error: Error) => void
): Unsubscribe {
  const docRef = getCanvasDocRef(canvasId);
  
  return onSnapshot(
    docRef,
    (docSnap) => {
      debugLog('sync', 'subscribeToCanvas snapshot', { canvasId, exists: docSnap.exists() });
      if (docSnap.exists()) {
        const data = docSnap.data();
        const canvas: CanvasDocument = {
          id: canvasId,
          objects: data.objects || [],
          lastUpdated: data.lastUpdated?.toMillis() || Date.now(),
          createdBy: data.createdBy || '',
          createdAt: data.createdAt?.toMillis() || Date.now(),
        };
        onUpdate(canvas);
      } else {
        onUpdate(null);
      }
    },
    (error) => {
      debugError('sync', 'Canvas subscription error:', error);
      if (onError) {
        onError(error);
      }
    }
  );
}

/**
 * Check if canvas exists in Firestore
 * @param canvasId - Canvas ID to check
 * @returns True if canvas exists, false otherwise
 */
export async function canvasExists(canvasId: string): Promise<boolean> {
  try {
    const docRef = getCanvasDocRef(canvasId);
    const docSnap = await getDoc(docRef);
    return docSnap.exists();
  } catch (error) {
    debugError('sync', 'Error checking canvas existence:', error);
    return false;
  }
}

/**
 * Initialize canvas if it doesn't exist (ensures "main" canvas is available)
 * @param canvasId - Canvas ID to initialize
 * @param userId - User ID who will be the creator
 * @returns Promise that resolves when canvas is ready
 */
export async function ensureCanvasExists(
  canvasId: string,
  userId: string
): Promise<void> {
  try {
    const exists = await canvasExists(canvasId);
    if (!exists) {
      await createCanvas(canvasId, userId);
    }
  } catch (error) {
    debugError('sync', 'Error ensuring canvas exists:', error);
    throw error;
  }
}

/**
 * V2: List all canvas objects from subcollection
 */
export async function listCanvasObjectsV2(canvasId: string): Promise<CanvasObject[]> {
  const colRef = getObjectsCollectionRef(canvasId);
  const snap = await getDocs(colRef);
  return snap.docs.map(d => d.data() as CanvasObject);
}

/**
 * V2: Subscribe to the objects subcollection
 */
export function subscribeToCanvasObjectsV2(
  canvasId: string,
  onUpdate: (objects: CanvasObject[]) => void,
  onError?: (error: Error) => void
): Unsubscribe {
  const colRef = getObjectsCollectionRef(canvasId);
  return onSnapshot(
    colRef,
    async (snap) => {
      const objs = snap.docs.map(d => d.data() as CanvasObject);
      onUpdate(objs);
    },
    (error) => {
      debugError('sync', 'Objects subscription error (v2):', error);
      if (onError) onError(error as any);
    }
  );
}

/**
 * V2: Upsert single object doc
 */
export async function upsertObjectV2(canvasId: string, object: CanvasObject): Promise<void> {
  await setDoc(getObjectDocRef(canvasId, object.id), object);
}

/**
 * V2: Update object doc with partial fields
 */
export async function updateObjectV2(
  canvasId: string,
  objectId: string,
  updates: Partial<CanvasObject>,
  userId: string
): Promise<void> {
  await updateDoc(getObjectDocRef(canvasId, objectId), {
    ...updates,
    updatedAt: Date.now(),
    lastModifiedBy: userId,
  } as any);
}

/**
 * V2: Delete object doc
 */
export async function deleteObjectV2(canvasId: string, objectId: string, _userId: string): Promise<void> {
  await deleteDoc(getObjectDocRef(canvasId, objectId));
}

/**
 * V2: Batch replace objects via writeBatch (arrange/delete scenarios)
 */
export async function batchReplaceObjectsV2(canvasId: string, nextObjects: CanvasObject[], _userId: string): Promise<void> {
  const colRef = getObjectsCollectionRef(canvasId);
  const snap = await getDocs(colRef);
  const nextIds = new Set<string>(nextObjects.map(o => o.id));
  const batch = writeBatch(db);
  // Upsert all next objects
  for (const obj of nextObjects) {
    batch.set(getObjectDocRef(canvasId, obj.id), obj);
  }
  // Prune removed objects
  for (const d of snap.docs) {
    if (!nextIds.has(d.id)) {
      batch.delete(d.ref);
    }
  }
  await batch.commit();
}

/**
 * V2: Idempotent migration from legacy array to subcollection
 */
export async function migrateCanvasToV2(canvasId: string): Promise<void> {
  try {
    const docRef = getCanvasDocRef(canvasId);
    const docSnap = await getDoc(docRef);
    const legacyObjects: CanvasObject[] = docSnap.exists() ? ((docSnap.data() as any).objects || []) : [];
    const currentV2 = await getDocs(getObjectsCollectionRef(canvasId));
    const hasV2 = currentV2.size > 0;
    if (!hasV2 && legacyObjects.length > 0) {
      debugLog('sync', 'migrating legacy array -> v2 subcollection', { canvasId, count: legacyObjects.length });
      const batch = writeBatch(db);
      for (const obj of legacyObjects) {
        batch.set(getObjectDocRef(canvasId, obj.id), obj);
      }
      await batch.commit();
    }
  } catch (e) {
    debugError('sync', 'migration to v2 failed', e);
  }
}
