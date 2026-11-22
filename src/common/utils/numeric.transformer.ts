import { ValueTransformer } from 'typeorm';

// pg returns NUMERIC columns as strings; the API exposes them as numbers.
export const numericTransformer: ValueTransformer = {
  to: (value?: number | null) => value,
  from: (value?: string | null) =>
    value === null || value === undefined ? null : Number(value),
};
