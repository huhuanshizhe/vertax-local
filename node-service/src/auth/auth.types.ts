export type ClientLoginUserResponse = {
  authenticated: boolean;
  userId: string | null;
  name: string | null;
  email: string | null;
  phone: string | null;
  company: string | null;
  loggedInAt: string | null;
  updatedAt: string | null;
};

export type ClientLoginCompleteBody = {
  userId: string;
  name?: string;
  email?: string;
  phone?: string;
  company?: string;
};

export const SINGLETON_ID = 1;

export const MOCK_USER = {
  userId: 'vertax-dev-mock-user',
  name: 'Dev Mock User',
  email: 'dev-mock@vertax.local',
  phone: '',
  company: 'Vertax Dev',
} as const;
