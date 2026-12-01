import { getCurrentUser } from '@77-zhike/app-sdk/server';
import snapshot from '../dashboard/snapshot.json';
import { getDashboardAccess } from '../dashboard/access.js';
import { projectDashboard } from '../dashboard/projection.js';

export default async function readWeeklyDashboard() {
  getCurrentUser();
  const access = getDashboardAccess();
  return { access, snapshotJson: JSON.stringify(projectDashboard(snapshot, access)) };
}
