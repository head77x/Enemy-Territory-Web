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
 * web_module.c
 *
 * Loads cgame, qagame and ui, which are WebAssembly side modules.
 *
 * The engine unloads and reloads a module at every map change and counts on getting it back with fresh
 * global variables, as dlclose and dlopen do on Linux. Emscripten keeps a module once it is loaded, with
 * the values its variables had. So the first load keeps a copy of the module's data (relocated, before any
 * of its code has run), and every later load puts that copy back.
 */

#include <dlfcn.h>
#include <stdint.h>
#include <stdlib.h>
#include "../game/q_shared.h"
#include "../qcommon/qcommon.h"
#include "web_local.h"

#define MAX_MODULES 8

typedef struct {
	char path[MAX_OSPATH];
	void *handle;
	byte *data;             /* the module's static data */
	int size;
	byte *fresh;            /* a copy of its first freshSize bytes; the rest starts as zero */
	int freshSize;
} webModule_t;

/* The first fields of what an Emscripten dlopen handle points at (struct dso in its dynlink.h). */
typedef struct {
	void *event;
	int flags;
	uint8_t mem_allocated;
	void *mem_addr;
	size_t mem_size;
} dsoHead_t;

static webModule_t modules[MAX_MODULES];

static qboolean KeepFreshData( webModule_t *m ) {
	const dsoHead_t *dso = m->handle;

	m->data = dso->mem_addr;
	m->size = dso->mem_size;
	for ( m->freshSize = m->size; m->freshSize > 0 && !m->data[m->freshSize - 1]; m->freshSize-- ) {
	}
	m->fresh = malloc( m->freshSize ? m->freshSize : 1 );
	if ( !m->fresh ) {
		return qfalse;
	}
	memcpy( m->fresh, m->data, m->freshSize );
	return qtrue;
}

/* Answers the module at path with fresh data, or NULL (dlerror says why). */
void *Web_OpenModule( const char *path ) {
	webModule_t *m = NULL;
	int i;

	for ( i = 0; i < MAX_MODULES; i++ ) {
		if ( modules[i].handle && !strcmp( modules[i].path, path ) ) {
			m = &modules[i];
			memcpy( m->data, m->fresh, m->freshSize );
			memset( m->data + m->freshSize, 0, m->size - m->freshSize );
			return m->handle;
		}
		if ( !m && !modules[i].handle ) {
			m = &modules[i];
		}
	}
	if ( !m ) {
		return NULL;
	}
	m->handle = dlopen( path, RTLD_NOW );
	if ( !m->handle ) {
		return NULL;
	}
	Q_strncpyz( m->path, path, sizeof( m->path ) );
	if ( !KeepFreshData( m ) ) {
		Com_Error( ERR_FATAL, "Web_OpenModule: out of memory for %s", path );
	}
	return m->handle;
}
