/*
 * This file is part of the browser (WebAssembly) port of the Enemy Territory GPL source code.
 * Added in 2026; it is not part of the original release.
 *
 * This program is free software: you can redistribute it and/or modify it under the terms of the
 * GNU General Public License as published by the Free Software Foundation, either version 3 of the
 * License, or (at your option) any later version. It is distributed WITHOUT ANY WARRANTY.
 * See COPYING.txt at the top of the repository.
 */

/*

/*
 * web_net.c
 *
 * A browser has no UDP. A game and its server in the same tab talk through the engine's own loopback and
 * need nothing from here; there is no other transport yet.
 */

#include "../game/q_shared.h"
#include "../qcommon/qcommon.h"
#include "web_local.h"

void NET_Init( void ) {
}

void NET_Shutdown( void ) {
}

void NET_Restart( void ) {
}

/* The browser decides when the next frame comes. */
void NET_Sleep( int msec ) {
}

qboolean Sys_StringToAdr( const char *s, netadr_t *a ) {
	return qfalse;
}

qboolean Sys_IsLANAddress( netadr_t adr ) {
	return adr.type == NA_LOOPBACK;
}

void Sys_ShowIP( void ) {
	Com_Printf( "A browser does not tell its IP address\n" );
}

qboolean Sys_GetPacket( netadr_t *net_from, msg_t *net_message ) {
	return qfalse;
}

void Sys_SendPacket( int length, const void *data, netadr_t to ) {
}
