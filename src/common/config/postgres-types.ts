import { types } from 'pg';

types.setTypeParser(20, (value) => Number(value));