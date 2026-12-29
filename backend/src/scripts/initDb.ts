import { getDb, closeDb, getSettings } from '../db.js';
import { envConfig } from '../config.js';

getDb();
const settings = getSettings();
console.log('[DB] SQLite initialized at:', envConfig.databasePath);
console.log('[DB] Motor capacities:', settings.motor1_max_flow_lpm, 'L/min |', settings.motor2_max_flow_lpm, 'L/min');
console.log('[DB] Motor 2 Warning threshold:', settings.motor2_warning_lpm, 'L/min (Critical:', settings.motor2_critical_lpm, 'L/min)');
console.log('[DB] Motor 2 level indicator offset: -', settings.motor2_level_offset, 'levels of', settings.flow_level_steps);
closeDb();
