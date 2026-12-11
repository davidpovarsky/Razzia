import { SESSION_ROLES } from "@qa/source/packages/common/src/constants"
const expired=()=>document.documentElement.dataset.qaState==="expired"
export const getToken=()=>expired()?null:"synthetic-design-consent-session"
export const getClientId=()=>expired()?"":"synthetic-design-consent-owner"
export const isExpired=()=>expired()
export const getRole=()=>expired()?SESSION_ROLES.PLAYER:SESSION_ROLES.MANAGER
export const ensureSession=async()=>{
  if(expired()) throw new Error("Synthetic consent session is expired")
  return {token:getToken()!,clientId:getClientId(),role:getRole(),expiresAt:Math.floor(Date.now()/1000)+600}
}
export const setToken=()=>{throw new Error("Credential changes are outside this visual fixture")}
export const clearToken=()=>{throw new Error("Credential changes are outside this visual fixture")}
export const markExplicitLogout=()=>{throw new Error("Credential changes are outside this visual fixture")}
