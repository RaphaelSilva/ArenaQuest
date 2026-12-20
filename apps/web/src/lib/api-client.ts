'use client';

import type { FetchWithAuthOptions } from './fetch-with-auth';
import { fetchWithAuth } from './fetch-with-auth';

const API_VERSION = '/v1';
import * as topicsApiModule from './topics-api';
import * as tasksApiModule from './tasks-api';
import * as accountApiModule from './account-api';
import * as adminTopicsApiModule from './admin-topics-api';
import * as adminTagsApiModule from './admin-tags-api';
import * as adminTasksApiModule from './admin-tasks-api';
import * as adminUsersApiModule from './admin-users-api';
import * as adminMediaApiModule from './admin-media-api';
import * as adminEnrollmentApiModule from './admin-enrollment-api';
import * as adminGroupsApiModule from './admin-groups-api';
import * as adminEventsApiModule from './admin-events-api';
import * as adminGamificationApiModule from './admin-gamification-api';
import * as adminBillingApiModule from './admin-billing-api';
import * as adminStorageApiModule from './admin-storage-api';
import * as meBillingApiModule from './me-billing-api';
import * as progressApiModule from './progress-api';
import * as dashboardApiModule from './dashboard-api';
import * as commentsApiModule from './comments-api';
import * as notesApiModule from './notes-api';
import * as submissionsApiModule from './submissions-api';
import * as missionsApiModule from './missions-api';
import * as profileApiModule from './profile-api';

// HTTP transport interface — injectable for testing
export interface HttpTransport {
  (method: string, path: string, options?: FetchWithAuthOptions): Promise<Response>;
}

// Create transport wrapper around fetchWithAuth
export function createFetchTransport(
  token: string | null,
  refreshFn: () => Promise<string | null>,
  onTokenUpdate: (token: string) => void,
  onSessionExpired: () => void,
): HttpTransport {
  return async (method: string, path: string, options?: FetchWithAuthOptions): Promise<Response> => {
    const apiUrl = process.env.NEXT_PUBLIC_API_URL ?? '';
    return fetchWithAuth(
      `${apiUrl}${API_VERSION}${path}`,
      {
        ...options,
        method,
        headers: {
          'Content-Type': 'application/json',
          ...(options?.headers ?? {}),
        },
      },
      token,
      refreshFn,
      onTokenUpdate,
      onSessionExpired,
    );
  };
}

// Main ApiClient class
export class ApiClient {
  private http: HttpTransport;

  constructor(
    token: string | null,
    refreshFn: () => Promise<string | null>,
    onTokenUpdate: (token: string) => void,
    onSessionExpired: () => void,
  ) {
    this.http = createFetchTransport(token, refreshFn, onTokenUpdate, onSessionExpired);
  }

  // Domain-grouped namespaces
  get topics() {
    return topicsApiModule.createTopicsApi(this.http);
  }

  get tasks() {
    return tasksApiModule.createTasksApi(this.http);
  }

  get account() {
    return accountApiModule.createAccountApi(this.http);
  }

  get profile() {
    return profileApiModule.createProfileApi(this.http);
  }

  get adminTopics() {
    return adminTopicsApiModule.createAdminTopicsApi(this.http);
  }

  get adminTags() {
    return adminTagsApiModule.createAdminTagsApi(this.http);
  }

  get adminTasks() {
    return adminTasksApiModule.createAdminTasksApi(this.http);
  }

  get adminUsers() {
    return adminUsersApiModule.createAdminUsersApi(this.http);
  }

  get adminMedia() {
    return adminMediaApiModule.createAdminMediaApi(this.http);
  }

  get adminEnrollment() {
    return adminEnrollmentApiModule.createAdminEnrollmentApi(this.http);
  }

  get adminGroups() {
    return adminGroupsApiModule.createAdminGroupsApi(this.http);
  }

  get adminEvents() {
    return adminEventsApiModule.createAdminEventsApi(this.http);
  }

  get adminGamification() {
    return adminGamificationApiModule.createAdminGamificationApi(this.http);
  }

  get adminBilling() {
    return adminBillingApiModule.createAdminBillingApi(this.http);
  }

  get adminStorage() {
    return adminStorageApiModule.createAdminStorageApi(this.http);
  }

  get meBilling() {
    return meBillingApiModule.createMeBillingApi(this.http);
  }

  get progress() {
    return progressApiModule.createProgressApi(this.http);
  }

  get dashboard() {
    return dashboardApiModule.createDashboardApi(this.http);
  }

  get comments() {
    return commentsApiModule.createCommentsApi(this.http);
  }

  get notes() {
    return notesApiModule.createNotesApi(this.http);
  }

  get submissions() {
    return submissionsApiModule.createSubmissionsApi(this.http);
  }

  get missions() {
    return missionsApiModule.createMissionsApi(this.http);
  }
}
