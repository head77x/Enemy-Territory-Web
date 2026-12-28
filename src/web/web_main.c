/*
===========================================================================

Wolfenstein: Enemy Territory GPL Source Code
Copyright (C) 1999-2010 id Software LLC, a ZeniMax Media company. 

This file is part of the Wolfenstein: Enemy Territory GPL Source Code (Wolf ET Source Code).  

Wolf ET Source Code is free software: you can redistribute it and/or modify
it under the terms of the GNU General Public License as published by
the Free Software Foundation, either version 3 of the License, or
(at your option) any later version.

Wolf ET Source Code is distributed in the hope that it will be useful,
but WITHOUT ANY WARRANTY; without even the implied warranty of
MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
GNU General Public License for more details.

You should have received a copy of the GNU General Public License
along with Wolf ET Source Code.  If not, see <http://www.gnu.org/licenses/>.

In addition, the Wolf: ET Source Code is also subject to certain additional terms. You should have received a copy of these additional terms immediately following the terms and conditions of the GNU General Public License which accompanied the Wolf ET Source Code.  If not, please request a copy in writing from id Software at the address below.

If you have questions concerning this license or the applicable additional terms, you may contact in writing id Software LLC, c/o ZeniMax Media Inc., Suite 120, Rockville, Maryland 20850 USA.

===========================================================================
*/

/*
 * web_main.c -- system functions and main loop of the browser build
 *
 * Added in 2026 for the browser (WebAssembly) port; not part of the original release. The event queue and
 * the streaming functions follow unix/unix_main.c.
 *
 * The page (or the Worker) that runs the engine sets Module.host, an object with the functions called below:
 * onPrint( text ), onFatal( text ), onQuit(), onOpenURL( url ).
 */

#include <dlfcn.h>
#include <emscripten.h>
#include <stdarg.h>
#include <stdio.h>
#include <stdlib.h>
#include <sys/stat.h>
#include <unistd.h>
#include "../game/q_shared.h"
#include "../qcommon/qcommon.h"
#include "../renderer/tr_public.h"
#include "../unix/linux_local.h"
#include "web_local.h"

/* *INDENT-OFF* */
EM_JS( void, Web_HostPrint, ( const char *text ), { Module.host.onPrint( UTF8ToString( text ) ); } );
EM_JS( void, Web_HostFatal, ( const char *text ), { Module.host.onFatal( UTF8ToString( text ) ); } );
EM_JS( void, Web_HostQuit, ( void ), { Module.host.onQuit(); } );
EM_JS( void, Web_HostOpenURL, ( const char *url ), { Module.host.onOpenURL( UTF8ToString( url ) ); } );
/* *INDENT-ON* */

/* =======================================================================
   Ending
   ======================================================================= */

static qboolean stopped;

static void Web_Stop( void ) {
	stopped = qtrue;
	emscripten_cancel_main_loop();
}

void Sys_Exit( int ex ) {
	Web_Stop();
	Web_HostQuit();
	emscripten_force_exit( ex );
}

void Sys_Quit( void ) {
	CL_Shutdown();
	Sys_Exit( 0 );
}

void QDECL Sys_Error( const char *error, ... ) {
	char text[4096];
	va_list argptr;

	va_start( argptr, error );
	Q_vsnprintf( text, sizeof( text ), error, argptr );
	va_end( argptr );

	Web_Stop();
	Web_HostFatal( text );
	emscripten_force_exit( 1 );
}

void Sys_Init( void ) {
	Cvar_Set( "arch", "web wasm32" );
	Cvar_Set( "username", Sys_GetCurrentUser() );
}

void Sys_Print( const char *msg ) {
	Web_HostPrint( msg );
}

/* =======================================================================
   Modules
   ======================================================================= */

char *Sys_GetDLLName( const char *name ) {
	return va( "%s.mp.wasm32.so", name );
}

void Sys_UnloadDll( void *dllHandle ) {
	/* The module stays in memory; Web_OpenModule gives it fresh data when it is loaded again. */
}

/*
=================
Sys_LoadDll

The browser build ships its own modules beside the engine, in the engine's own directory. Modules inside
pk3 files are for other systems, so unlike on those, nothing is extracted for a pure server.
=================
*/

/* A pure server asks for the checksum of the pk3 a module came from. Opening the official module there marks
   that pk3 as used, which is what extracting it does on other systems. */
static void TouchOfficialModule( const char *name ) {
	fileHandle_t f;

	FS_FOpenFileRead( va( "%s.mp.i386.so", name ), &f, qfalse );
	if ( f ) {
		FS_FCloseFile( f );
	}
}

void *Sys_LoadDll( const char *name, char *fqpath, int( QDECL * *entryPoint ) ( int, ... ),
				   int ( QDECL *systemcalls )( int, ... ) ) {
	void *libHandle;
	void ( *dllEntry )( int ( *syscallptr )( int, ... ) );
	const char *path = va( "/engine/%s", Sys_GetDLLName( name ) );

	*fqpath = 0;
	TouchOfficialModule( name );
	Com_Printf( "Sys_LoadDll(%s)... ", path );
	libHandle = Web_OpenModule( path );
	if ( !libHandle ) {
		Com_Printf( "failed: %s\n", dlerror() );
		return NULL;
	}
	Q_strncpyz( fqpath, path, MAX_QPATH );
	dllEntry = dlsym( libHandle, "dllEntry" );
	*entryPoint = dlsym( libHandle, "vmMain" );
	if ( !*entryPoint || !dllEntry ) {
		Com_Printf( "failed: no vmMain or dllEntry\n" );
		return NULL;
	}
	dllEntry( systemcalls );
	Com_Printf( "ok\n" );
	return libHandle;
}

/* =======================================================================
   Streaming (cinematics and music): plain reads
   ======================================================================= */

void Sys_InitStreamThread( void ) {
}

void Sys_ShutdownStreamThread( void ) {
}

void Sys_BeginStreamedFile( fileHandle_t f, int readAhead ) {
}

void Sys_EndStreamedFile( fileHandle_t f ) {
}

int Sys_StreamedRead( void *buffer, int size, int count, fileHandle_t f ) {
	return FS_Read( buffer, size * count, f );
}

void Sys_StreamSeek( fileHandle_t f, int offset, int origin ) {
	FS_Seek( f, offset, origin );
}

/* =======================================================================
   Event queue
   ======================================================================= */

#define MAX_QUED_EVENTS     256
#define MASK_QUED_EVENTS    ( MAX_QUED_EVENTS - 1 )

static sysEvent_t eventQue[MAX_QUED_EVENTS];
static int eventHead = 0;
static int eventTail = 0;
static byte sys_packetReceived[MAX_MSGLEN];

/*
================
Sys_QueEvent

A time of 0 will get the current time
Ptr should either be null, or point to a block of data that can
be freed by the game later.
================
*/
void Sys_QueEvent( int time, sysEventType_t type, int value, int value2, int ptrLength, void *ptr ) {
	sysEvent_t *ev = &eventQue[eventHead & MASK_QUED_EVENTS];

	if ( eventHead - eventTail >= MAX_QUED_EVENTS ) {
		Com_Printf( "Sys_QueEvent: overflow\n" );
		// we are discarding an event, but don't leak memory
		if ( ev->evPtr ) {
			Z_Free( ev->evPtr );
		}
		eventTail++;
	}

	eventHead++;

	if ( time == 0 ) {
		time = Sys_Milliseconds();
	}

	ev->evTime = time;
	ev->evType = type;
	ev->evValue = value;
	ev->evValue2 = value2;
	ev->evPtrLength = ptrLength;
	ev->evPtr = ptr;
}

sysEvent_t Sys_GetEvent( void ) {
	sysEvent_t ev;
	msg_t netmsg;
	netadr_t adr;

	if ( eventHead == eventTail ) {
		MSG_Init( &netmsg, sys_packetReceived, sizeof( sys_packetReceived ) );
		if ( Sys_GetPacket( &adr, &netmsg ) ) {
			// copy out to a seperate buffer for qeueing
			int len = sizeof( netadr_t ) + netmsg.cursize;
			netadr_t *buf = Z_Malloc( len );

			*buf = adr;
			memcpy( buf + 1, netmsg.data, netmsg.cursize );
			Sys_QueEvent( 0, SE_PACKET, 0, 0, len, buf );
		}
	}

	if ( eventHead > eventTail ) {
		eventTail++;
		return eventQue[( eventTail - 1 ) & MASK_QUED_EVENTS];
	}

	// create an empty event to return
	memset( &ev, 0, sizeof( ev ) );
	ev.evTime = Sys_Milliseconds();
	return ev;
}

/* A console command from the page. */
EMSCRIPTEN_KEEPALIVE void Web_Command( const char *text ) {
	int len = strlen( text ) + 1;
	char *copy = Z_Malloc( len );

	memcpy( copy, text, len );
	Sys_QueEvent( 0, SE_CONSOLE, 0, 0, len, copy );
}

/* =======================================================================
   Small things the browser has no use for
   ======================================================================= */

qboolean Sys_CheckCD( void ) {
	return qtrue;
}

void Sys_BeginProfiling( void ) {
}

qboolean Sys_LowPhysicalMemory() {
	return qfalse;
}

char *Sys_GetClipboardData( void ) {
	return NULL;
}

void Sys_Chmod( char *file, int mode ) {
}

void Sys_StartProcess( char *cmdline, qboolean doexit ) {
	Com_Printf( "Sys_StartProcess: not available in the browser\n" );
}

void Sys_OpenURL( const char *url, qboolean doexit ) {
	Web_HostOpenURL( url );
}

qboolean Sys_IsNumLockDown( void ) {
	return qfalse;
}

/* C version of unix/snapvector.asm: round to the nearest whole number. */
void Sys_SnapVector( float *v ) {
	v[0] = rintf( v[0] );
	v[1] = rintf( v[1] );
	v[2] = rintf( v[2] );
}

/* There is no compiler for qvm files here; the modules are native. */
void VM_Compile( struct vm_s *vm, void *header ) {
	Com_Error( ERR_FATAL, "VM_Compile: not available in the browser" );
}

int VM_CallCompiled( struct vm_s *vm, int *args ) {
	return 0;
}

/* =======================================================================
   Main
   ======================================================================= */

/* A browser shows what was drawn when the frame's code has ended. While a map loads, the game draws the screen
   again for every file; nobody would see those pictures, and drawing them can take longer than the loading. */
static qboolean pictureDrawn;

qboolean Web_PictureWanted( void ) {
	if ( pictureDrawn ) {
		return qfalse;
	}
	pictureDrawn = qtrue;
	return qtrue;
}

static void Web_Frame( void ) {
	pictureDrawn = qfalse;
	if ( !stopped ) {
		Com_Frame();
	}
}

int main( int argc, char *argv[] ) {
	int len, i;
	char *cmdline;
	void Sys_SetDefaultCDPath( const char *path );
	void Sys_SetDefaultInstallPath( const char *path );
	void Sys_SetDefaultHomePath( const char *path );

	Sys_SetDefaultCDPath( "" );
	Sys_SetDefaultInstallPath( "/game" );       // read only: the pk3 files
	Sys_SetDefaultHomePath( "/home" );          // written: settings, profiles, demos

	// merge the command line, this is kinda silly
	for ( len = 1, i = 1; i < argc; i++ )
		len += strlen( argv[i] ) + 1;
	cmdline = malloc( len );
	*cmdline = 0;
	for ( i = 1; i < argc; i++ ) {
		if ( i > 1 ) {
			strcat( cmdline, " " );
		}
		strcat( cmdline, argv[i] );
	}

	Com_Init( cmdline );
	NET_Init();
	if ( stopped ) {
		return 1;
	}

	// one engine frame per displayed frame; main returns and the runtime stays alive
#ifdef DEDICATED
	emscripten_set_main_loop( Web_Frame, 40, 0 );
#else
	emscripten_set_main_loop( Web_Frame, 0, 0 );
#endif
	return 0;
}
