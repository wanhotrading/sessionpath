import {instrument} from './instrument.mjs';
import {loadChartConfiguration,mountAssistantChat} from '../assistant-chat.mjs?v=replay-return-20261207';
mountAssistantChat({instrument,getChartConfiguration:loadChartConfiguration});
