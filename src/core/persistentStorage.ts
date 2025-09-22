import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

export class PersistentStorage {
	private storagePath: string;
	private data: Record<string, unknown> = {};
	private isLoaded = false;

	constructor(filename = 'escpos-device-config.json') {
		// Store in user's home directory/.escpos-lib/
		const configDir = path.join(os.homedir(), '.escpos-lib');
		this.storagePath = path.join(configDir, filename);
		this.ensureDirectoryExists();
		this.loadData();
	}

	private ensureDirectoryExists(): void {
		const dir = path.dirname(this.storagePath);
		if (!fs.existsSync(dir)) {
			fs.mkdirSync(dir, { recursive: true });
		}
	}

	private loadData(): void {
		if (this.isLoaded) return;

		// Retry logic for file system operations
		let retries = 3;
		while (retries > 0) {
			try {
				if (fs.existsSync(this.storagePath)) {
					const fileContent = fs.readFileSync(this.storagePath, 'utf8');
					this.data = JSON.parse(fileContent);
				}
				break; // Success, exit retry loop
			} catch (error) {
				retries--;
				console.warn(`Failed to load storage data (${3 - retries}/3):`, error);

				if (retries === 0) {
					// Try to restore from backup as last resort
					const backupPath = `${this.storagePath}.backup`;
					if (fs.existsSync(backupPath)) {
						try {
							console.log('Attempting to restore from backup...');
							const backupContent = fs.readFileSync(backupPath, 'utf8');
							this.data = JSON.parse(backupContent);
							console.log('Successfully restored from backup');
							break;
						} catch (backupError) {
							console.error('Backup restore failed:', backupError);
						}
					}
					console.error('All retries exhausted, using empty data');
					this.data = {};
				} else {
					// Wait before retry (exponential backoff)
					const delay = (3 - retries) * 100;
					this.sleep(delay);
				}
			}
		}
		this.isLoaded = true;
	}

	private sleep(ms: number): void {
		const start = Date.now();
		while (Date.now() - start < ms) {
			// Synchronous sleep for retry logic
		}
	}

	private saveData(): void {
		// Retry logic for save operations
		let retries = 3;
		while (retries > 0) {
			try {
				// Create backup before saving
				if (fs.existsSync(this.storagePath)) {
					const backupPath = `${this.storagePath}.backup`;
					fs.copyFileSync(this.storagePath, backupPath);
				}

				fs.writeFileSync(this.storagePath, JSON.stringify(this.data, null, 2));
				break; // Success, exit retry loop
			} catch (error) {
				retries--;
				console.error(`Failed to save storage data (${3 - retries}/3):`, error);

				if (retries === 0) {
					console.error('All save retries exhausted');
					throw error;
				} else {
					// Wait before retry (exponential backoff)
					const delay = (3 - retries) * 200;
					this.sleep(delay);
				}
			}
		}
	}

	setValue<T>(key: string, value: T): void {
		this.loadData();
		this.data[key] = value;
		this.saveData();
	}

	getValue<T>(key: string): T | undefined {
		this.loadData();
		return this.data[key] as T | undefined;
	}

	getAllValues(): Record<string, unknown> {
		this.loadData();
		return { ...this.data };
	}

	unsetValue(key: string): void {
		this.loadData();
		delete this.data[key];
		this.saveData();
	}

	clear(): void {
		this.data = {};
		this.saveData();
	}

	getStoragePath(): string {
		return this.storagePath;
	}
}

// Create singleton instance
const storage = new PersistentStorage();

// Export interface compatible with node-global-storage
export const setValue = <T>(key: string, value: T): void =>
	storage.setValue(key, value);
export const getValue = <T>(key: string): T | undefined =>
	storage.getValue<T>(key);
export const getAllValues = (): Record<string, unknown> =>
	storage.getAllValues();
export const unsetValue = (key: string): void => storage.unsetValue(key);
export const clear = (): void => storage.clear();
export const getStoragePath = (): string => storage.getStoragePath();

export default storage;
