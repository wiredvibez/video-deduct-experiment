/**
 * Field registry management and normalization
 */

import { readFileSync, writeFileSync, existsSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const REGISTRY_PATH = join(__dirname, '../../output/field-registry.json');

/**
 * Load the current field registry
 * @returns {{ version: string, last_updated: string, fields: string[] }}
 */
export function loadRegistry() {
  if (!existsSync(REGISTRY_PATH)) {
    // Create default registry
    const defaultRegistry = {
      version: '1.0',
      last_updated: new Date().toISOString(),
      fields: [
        'entertainment', 'education', 'fitness', 'food', 'news', 'lifestyle',
        'technology', 'business', 'art', 'music', 'sports', 'travel',
        'fashion', 'gaming', 'politics', 'science', 'comedy', 'beauty',
        'pets', 'automotive', 'real-estate', 'finance', 'parenting',
        'health', 'motivation', 'diy', 'photography', 'nature', 'history', 'spirituality'
      ]
    };
    saveRegistry(defaultRegistry);
    return defaultRegistry;
  }

  const content = readFileSync(REGISTRY_PATH, 'utf-8');
  return JSON.parse(content);
}

/**
 * Save the field registry
 * @param {{ version: string, last_updated: string, fields: string[] }} registry
 */
export function saveRegistry(registry) {
  registry.last_updated = new Date().toISOString();
  writeFileSync(REGISTRY_PATH, JSON.stringify(registry, null, 2), 'utf-8');
}

/**
 * Get the list of fields
 * @returns {string[]}
 */
export function getFields() {
  const registry = loadRegistry();
  return registry.fields;
}

/**
 * Add a new field to the registry (if not exists)
 * @param {string} field - Field name to add
 * @returns {boolean} - True if added, false if already existed
 */
export function addField(field) {
  const registry = loadRegistry();
  const normalizedField = field.toLowerCase().trim();

  if (registry.fields.includes(normalizedField)) {
    return false;
  }

  registry.fields.push(normalizedField);
  saveRegistry(registry);
  return true;
}

/**
 * Process analysis result and update registry with new fields
 * @param {object} analysis - Analysis result from vision API
 * @returns {object} - Normalized analysis with registry updated
 */
export function normalizeAndUpdateRegistry(analysis) {
  const newFields = [];

  // Check primary field
  if (analysis.primary_field?.is_new) {
    const added = addField(analysis.primary_field.field);
    if (added) {
      newFields.push(analysis.primary_field.field);
    }
  }

  // Check secondary fields
  if (analysis.secondary_fields) {
    for (const field of analysis.secondary_fields) {
      if (field.is_new) {
        const added = addField(field.field);
        if (added) {
          newFields.push(field.field);
        }
      }
    }
  }

  return {
    ...analysis,
    _new_fields_added: newFields
  };
}
