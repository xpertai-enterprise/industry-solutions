export type RemotePrimitive = string | number | boolean | null
export type RemoteValue = RemotePrimitive | RemoteObject | RemoteValue[]
export interface RemoteObject { [key: string]: RemoteValue | undefined }
