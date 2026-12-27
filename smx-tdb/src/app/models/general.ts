export interface Route {
  url: string;
  text: string;
  icon?: string;
}

export enum MessageType {
  ERROR,
  INFO,
  SUCCESS
}

export interface UserRoles {
  isAdmin: boolean;
  isOrganizer: boolean;
}

export interface UserAccount extends UserRoles {
  id: number;
  email: string;
}

export interface LoginResponse extends UserRoles {
  token: string;
  expiresIn: number;
  userId: string;
}

export interface AuthData {
  email: string;
  password: string;
}
