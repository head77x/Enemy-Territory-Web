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
 * web_snd.c
 *
 * The sound "card". The engine mixes into a ring buffer and asks how far the card has played it; the page
 * takes the samples from the ring (Web_SoundRing) as its audio output needs them (Web_SoundAdvance).
 */

#include <emscripten.h>
#include "../client/snd_local.h"

#define RING_FRAMES 16384       /* per channel, a power of two: 0.37 s at 44100 Hz */

EM_JS( int, Web_HostSoundRate, ( void ), { return Module.host.onSoundStart(); } );
EM_JS( void, Web_HostSoundStop, ( void ), { Module.host.onSoundStop(); } );

static short ring[RING_FRAMES * 2];
static int playedFrames;

/* The page answers the sample rate it plays at, or 0 when it plays no sound. */
qboolean SNDDMA_Init( void ) {
	int rate = Web_HostSoundRate();

	if ( rate <= 0 ) {
		Com_Printf( "The page plays no sound\n" );
		return qfalse;
	}
	memset( ring, 0, sizeof( ring ) );
	playedFrames = 0;
	dma.channels = 2;
	dma.samplebits = 16;
	dma.speed = rate;
	dma.samples = RING_FRAMES * 2;
	dma.submission_chunk = 1;
	dma.buffer = (byte *)ring;
	return qtrue;
}

int SNDDMA_GetDMAPos( void ) {
	return ( playedFrames & ( RING_FRAMES - 1 ) ) * 2;
}

void SNDDMA_Shutdown( void ) {
	Web_HostSoundStop();
}

void SNDDMA_BeginPainting( void ) {
}

void SNDDMA_Submit( void ) {
}

EMSCRIPTEN_KEEPALIVE short *Web_SoundRing( void ) { return ring; }
EMSCRIPTEN_KEEPALIVE int Web_SoundRingFrames( void ) { return RING_FRAMES; }
EMSCRIPTEN_KEEPALIVE void Web_SoundAdvance( int frames ) { playedFrames += frames; }
