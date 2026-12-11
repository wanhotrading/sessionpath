import {instrument} from './instrument.mjs';
import {loadChartConfiguration,mountAssistantChat} from '../assistant-chat.mjs?v=flex-extension-20261211';
mountAssistantChat({instrument,getChartConfiguration:loadChartConfiguration});
