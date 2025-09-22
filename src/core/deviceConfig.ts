import * as storage from './persistentStorage';
import type { DeviceConfig } from './types';

// In-memory cache to prevent race conditions during USB events
const configCache = new Map<string, DeviceConfig>();
const cacheTimestamps = new Map<string, number>();
const CACHE_TTL = 30000; // 30 seconds cache TTL

const createDeviceKey = (vid: string, pid: string): string => {
	return `device_${vid}_${pid}`;
};

const isCacheValid = (key: string): boolean => {
	const timestamp = cacheTimestamps.get(key);
	return timestamp ? Date.now() - timestamp < CACHE_TTL : false;
};

const updateCache = (key: string, config: DeviceConfig): void => {
	configCache.set(key, { ...config });
	cacheTimestamps.set(key, Date.now());
};

const clearCacheEntry = (key: string): void => {
	configCache.delete(key);
	cacheTimestamps.delete(key);
};

const isValidBaudRate = (value: unknown): boolean => {
	return (
		value === 'not-supported' ||
		(typeof value === 'number' &&
			[
				110, 300, 600, 1200, 2400, 4800, 9600, 14400, 19200, 38400, 57600,
				115200, 128000, 256000,
			].includes(value))
	);
};

const validateConfig = (config: Partial<DeviceConfig>): boolean => {
	for (const [field, value] of Object.entries(config)) {
		switch (field) {
			case 'deviceType':
				if (
					typeof value !== 'string' ||
					!['printer', 'scanner', 'scale', 'unassigned'].includes(value)
				) {
					return false;
				}
				break;
			case 'brand':
			case 'model':
				if (typeof value !== 'string' || value.trim() === '') {
					return false;
				}
				break;
			case 'baudrate':
				if (!isValidBaudRate(value)) {
					return false;
				}
				break;
			case 'setToDefault':
				if (typeof value !== 'boolean') {
					return false;
				}
				break;
			default:
				return false;
		}
	}
	return true;
};

const filterDeviceKeys = (
	allValues: Record<string, unknown>,
): Record<string, DeviceConfig> => {
	const deviceConfigs: Record<string, DeviceConfig> = {};
	for (const key in allValues) {
		if (key.startsWith('device_')) {
			deviceConfigs[key] = allValues[key] as DeviceConfig;
		}
	}
	return deviceConfigs;
};

// Main functions
export const saveDeviceConfig = (
	vid: string,
	pid: string,
	config: DeviceConfig,
): void => {
	const key = createDeviceKey(vid, pid);
	try {
		storage.setValue<DeviceConfig>(key, config);
		// Update cache after successful save
		updateCache(key, config);
	} catch (error) {
		console.error(`Failed to save device config for ${vid}:${pid}:`, error);
		throw error;
	}
};

export const getDeviceConfig = (
	vid: string,
	pid: string,
): DeviceConfig | null => {
	const key = createDeviceKey(vid, pid);

	// Check cache first to avoid file I/O race conditions
	if (isCacheValid(key)) {
		const cached = configCache.get(key);
		if (cached) {
			return { ...cached };
		}
	}

	try {
		const stored = storage.getValue<DeviceConfig>(key);
		if (stored) {
			// Update cache with fresh data
			updateCache(key, stored);
			return stored;
		}
	} catch (error) {
		console.warn(`Failed to read device config for ${vid}:${pid}:`, error);
		// Return cached config if storage read fails
		const cached = configCache.get(key);
		if (cached) {
			console.log(`Using cached config for ${vid}:${pid} due to storage error`);
			return { ...cached };
		}
	}

	return null;
};

export const updateDeviceConfig = (
	vid: string,
	pid: string,
	config: Partial<DeviceConfig>,
): DeviceConfig | null => {
	if (!vid || !pid || !config || Object.keys(config).length === 0) {
		return null;
	}

	if (!validateConfig(config)) {
		return null;
	}

	const existingConfig = getDeviceConfig(vid, pid);
	if (!existingConfig) {
		return null;
	}

	const updatedConfig: DeviceConfig = { ...existingConfig, ...config };
	saveDeviceConfig(vid, pid, updatedConfig);
	return updatedConfig;
};

export const getAllDeviceConfig = (): Record<string, DeviceConfig> => {
	const allValues = storage.getAllValues();
	return filterDeviceKeys(allValues);
};

export const deleteDeviceConfig = (vid: string, pid: string): boolean => {
	const key = createDeviceKey(vid, pid);
	if (!storage.getValue<DeviceConfig>(key)) {
		// Also check cache in case storage is temporarily unavailable
		if (!configCache.has(key)) {
			return false;
		}
	}

	try {
		storage.unsetValue(key);
		// Clear from cache after successful deletion
		clearCacheEntry(key);
		return true;
	} catch (error) {
		console.error(`Failed to delete device config for ${vid}:${pid}:`, error);
		return false;
	}
};

export const clearAllDevices = (): boolean => {
	try {
		const allValues = storage.getAllValues();
		let deleted = 0;

		for (const key in allValues) {
			if (key.startsWith('device_')) {
				storage.unsetValue(key);
				deleted++;
			}
		}

		return deleted > 0;
	} catch {
		return false;
	}
};

export const hasDeviceConfig = (vid: string, pid: string): boolean => {
	const key = createDeviceKey(vid, pid);
	return storage.getValue<DeviceConfig>(key) !== undefined;
};

export const getDeviceCount = (): number => {
	const allValues = storage.getAllValues();
	return Object.keys(allValues).filter((key) => key.startsWith('device_'))
		.length;
};
