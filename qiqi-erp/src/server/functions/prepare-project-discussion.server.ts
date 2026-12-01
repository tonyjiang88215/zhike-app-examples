import { prepareProjectDiscussion } from '../project-workbench/discussion.js';
import type { ReviewPeriod } from '../../shared/project-review.js';
export default async function (input: { projectId: string; audience: 'internal' | 'customer'; selectedIds: string[]; note: string; /** 缺省沿用旧版项目范围；显式值由服务端校验归属。 */ stage?: string; /** 仅约束有业务日期的记录。 */ period?: ReviewPeriod }) { return prepareProjectDiscussion(input); }
