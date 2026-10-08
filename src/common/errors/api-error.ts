import { ErrorCode } from './error-code';

export interface FieldError {
  field: string;
  message: string;
}

export interface ApiError {
  statusCode: number;
  code: ErrorCode;
  message: string;
  requestId: string;
  fieldErrors?: FieldError[];
  timestamp: string;
  path: string;
}