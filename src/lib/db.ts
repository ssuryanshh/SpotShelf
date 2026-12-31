import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import {
  DEFAULT_SETTINGS,
  type AppSettings,
  type MediaItem,
  type PlaceImageRecord,
  type PlaceRecord,
  type TripList,
} from '../types';

interface SpotShelfDB extends DBSchema {
  places: {
    key: string;
    value: PlaceRecord;
    indexes: {
      'by-hash': string;
      'by-created': number;
      'by-scan': string;
    };
  };
  images: {
    key: string;
    value: PlaceImageRecord;
  };
  settings: {
    key: string;
    value: AppSettings;
  };
  tripLists: {
    key: string;
    value: TripList;
  };
  mediaItems: {
    key: string;
    value: MediaItem;
    indexes: {
      'by-shelf': string;
      'by-hash': string;
    };
  };
  mediaImages: {
    key: string;
    value: { id: string; blob: Blob; mimeType: string };
  };
}

const DB_NAME = 'spotshelf-db';
const DB_VERSION = 4;

let dbPromise: Promise<IDBPDatabase<SpotShelfDB>> | null = null;

export function getDB(): Promise<IDBPDatabase<SpotShelfDB>> {
  if (!dbPromise) {
    dbPromise = openDB<SpotShelfDB>(DB_NAME, DB_VERSION, {
      upgrade(db) {
        if (!db.objectStoreNames.contains('places')) {
          const placeStore = db.createObjectStore('places', { keyPath: 'id' });
          placeStore.createIndex('by-hash', 'fileHash');
          placeStore.createIndex('by-created', 'createdAt');
          placeStore.createIndex('by-scan', 'scanStatus');
        }
        if (!db.objectStoreNames.contains('images')) {
          db.createObjectStore('images', { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains('settings')) {
          db.createObjectStore('settings', { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains('tripLists')) {
          db.createObjectStore('tripLists', { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains('mediaItems')) {
          const mediaStore = db.createObjectStore('mediaItems', { keyPath: 'id' });
          mediaStore.createIndex('by-shelf', 'shelf');
          mediaStore.createIndex('by-hash', 'fileHash');
        }
        if (!db.objectStoreNames.contains('mediaImages')) {
          db.createObjectStore('mediaImages', { keyPath: 'id' });
        }
      },
    });
  }
  return dbPromise;
}

export async function getAllPlaces(): Promise<PlaceRecord[]> {
  const db = await getDB();
  const list = await db.getAll('places');
  return list.sort((a, b) => b.createdAt - a.createdAt);
}

export async function getExistingHashes(): Promise<Set<string>> {
  const db = await getDB();
  const keys = await db.getAllFromIndex('places', 'by-hash');
  return new Set(keys.map((p) => p.fileHash));
}

export async function savePlace(place: PlaceRecord): Promise<void> {
  const db = await getDB();
  await db.put('places', place);
}

export async function savePlaceWithImage(
  place: PlaceRecord,
  image: PlaceImageRecord
): Promise<void> {
  const db = await getDB();
  const tx = db.transaction(['places', 'images'], 'readwrite');
  await Promise.all([
    tx.objectStore('places').put(place),
    tx.objectStore('images').put(image),
    tx.done,
  ]);
}

export async function deletePlace(id: string): Promise<void> {
  const db = await getDB();
  const existing = await db.get('places', id);
  const tx = db.transaction(['places', 'images'], 'readwrite');
  const ops: Promise<unknown>[] = [
    tx.objectStore('places').delete(id),
    tx.objectStore('images').delete(id),
  ];
  for (const extraId of existing?.extraImageIds ?? []) {
    ops.push(tx.objectStore('images').delete(extraId));
  }
  ops.push(tx.done);
  await Promise.all(ops);
}

export async function deletePlacesBulk(ids: string[]): Promise<void> {
  const db = await getDB();
  const extraIds: string[] = [];
  for (const id of ids) {
    const existing = await db.get('places', id);
    if (existing?.extraImageIds?.length) extraIds.push(...existing.extraImageIds);
  }
  const tx = db.transaction(['places', 'images'], 'readwrite');
  const placeStore = tx.objectStore('places');
  const imgStore = tx.objectStore('images');
  for (const id of ids) {
    placeStore.delete(id);
    imgStore.delete(id);
  }
  for (const extraId of extraIds) {
    imgStore.delete(extraId);
  }
  await tx.done;
}

/**
 * Deletes a place record ONLY (keeping its image blob in IndexedDB so
 * it can be attached to a merged surviving place as an extra screenshot).
 */
export async function deletePlaceRecordOnly(id: string): Promise<void> {
  const db = await getDB();
  await db.delete('places', id);
}

export async function clearAllData(): Promise<void> {
  const db = await getDB();
  const tx = db.transaction(['places', 'images'], 'readwrite');
  await Promise.all([
    tx.objectStore('places').clear(),
    tx.objectStore('images').clear(),
    tx.done,
  ]);
}

export async function getPlaceImage(id: string): Promise<PlaceImageRecord | undefined> {
  const db = await getDB();
  return db.get('images', id);
}

export async function getAllThumbs(): Promise<Map<string, Blob>> {
  const db = await getDB();
  const records = await db.getAll('images');
  const map = new Map<string, Blob>();
  for (const rec of records) {
    map.set(rec.id, rec.thumbBlob);
  }
  return map;
}

export async function getSettings(): Promise<AppSettings> {
  const db = await getDB();
  const saved = await db.get('settings', 'default');
  if (!saved) return { ...DEFAULT_SETTINGS };
  return { ...DEFAULT_SETTINGS, ...saved };
}

export async function saveSettings(settings: AppSettings): Promise<void> {
  const db = await getDB();
  await db.put('settings', { ...settings, id: 'default' });
}

export async function getAllTripLists(): Promise<TripList[]> {
  const db = await getDB();
  const list = await db.getAll('tripLists');
  return list.sort((a, b) => b.updatedAt - a.updatedAt);
}

export async function saveTripList(list: TripList): Promise<void> {
  const db = await getDB();
  await db.put('tripLists', list);
}

export async function deleteTripList(id: string): Promise<void> {
  const db = await getDB();
  await db.delete('tripLists', id);
}

export async function getAllMediaItems(): Promise<MediaItem[]> {
  const db = await getDB();
  const list = await db.getAll('mediaItems');
  return list.sort((a, b) => b.createdAt - a.createdAt);
}

export async function saveMediaItem(item: MediaItem): Promise<void> {
  const db = await getDB();
  await db.put('mediaItems', item);
}

export async function deleteMediaItem(id: string): Promise<void> {
  const db = await getDB();
  const tx = db.transaction(['mediaItems', 'mediaImages'], 'readwrite');
  await Promise.all([
    tx.objectStore('mediaItems').delete(id),
    tx.objectStore('mediaImages').delete(id),
    tx.done,
  ]);
}

export async function saveMediaImage(
  id: string,
  blob: Blob,
  mimeType: string
): Promise<void> {
  const db = await getDB();
  await db.put('mediaImages', { id, blob, mimeType });
}

export async function getMediaImage(
  id: string
): Promise<{ id: string; blob: Blob; mimeType: string } | undefined> {
  const db = await getDB();
  return db.get('mediaImages', id);
}

export async function deleteMediaImage(id: string): Promise<void> {
  const db = await getDB();
  await db.delete('mediaImages', id);
}

export async function getAllMediaImageIds(): Promise<Set<string>> {
  const db = await getDB();
  const keys = await db.getAllKeys('mediaImages');
  return new Set(keys.map(String));
}
