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
 * web_input.c -- keys and mouse, as the page passes them on
 *
 * The page translates its keyboard events to the engine's key numbers (ui/keycodes.h). Mouse movement is
 * relative in the game and in its menus alike, so the page locks the pointer to the canvas.
 */

#include <emscripten.h>
#include "../client/client.h"
#include "web_local.h"

EM_JS( void, Web_HostWantPointer, ( int want ), { Module.host.onWantPointer( !!want ); } );

EMSCRIPTEN_KEEPALIVE void Web_Key( int key, int down ) {
	Sys_QueEvent( 0, SE_KEY, key, down ? qtrue : qfalse, 0, NULL );
}

EMSCRIPTEN_KEEPALIVE void Web_Char( int character ) {
	Sys_QueEvent( 0, SE_CHAR, character, 0, 0, NULL );
}

EMSCRIPTEN_KEEPALIVE void Web_Mouse( int dx, int dy ) {
	Sys_QueEvent( 0, SE_MOUSE, dx, dy, 0, NULL );
}

/* The page lost the keyboard: let go of everything that is held down. */
EMSCRIPTEN_KEEPALIVE void Web_ReleaseKeys( void ) {
	Key_ClearStates();
}

void IN_Init( void ) {
	Cvar_Get( "in_mouse", "1", CVAR_ARCHIVE );
	Web_HostWantPointer( qtrue );
}

void IN_Shutdown( void ) {
	Web_HostWantPointer( qfalse );
}

void IN_Frame( void ) {
}

void Sys_SendKeyEvents( void ) {
}
