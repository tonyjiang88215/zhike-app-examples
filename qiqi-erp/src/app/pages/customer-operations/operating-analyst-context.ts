import {createContext} from 'react';
import type {ToolResultView} from '@77-zhike/app-sdk/ui';
import type {OperatingQuery} from '../../../shared/operating-analysis.js';
export const AnalystContext=createContext<{ask(text:string,query?:OperatingQuery,name?:string):void;canSend:boolean;projectId?:string;activeReceipt?:string|null;resultPending?:boolean;showProcess?:boolean;presentDiagnosis?(view:ToolResultView):void}|null>(null);
