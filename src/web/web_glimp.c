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
 * web_glimp.c -- the canvas: creates the WebGL context and tells the renderer what it can do
 */

#include <emscripten.h>
#include <emscripten/html5.h>
#include "../renderer/tr_local.h"

/* The canvas is Module.canvas: a page's canvas, or the OffscreenCanvas a page gave to its Worker. */
EM_JS( void, Web_UseCanvas, ( void ), { specialHTMLTargets["#canvas"] = Module.canvas; } );
EM_JS_DEPS( web_glimp, "$specialHTMLTargets" );
EM_JS( void, Web_HostVideoMode, ( int width, int height ), { Module.host.onVideoMode( width, height ); } );
EM_JS( void, Web_HostFrame, ( int draws, int triangles, int bytes ), { Module.host.onFrame( draws, triangles, bytes ); } );

int gl_NormalFontBase = 0;     // debug text of the camera editor; see WGL_CallLists

static EMSCRIPTEN_WEBGL_CONTEXT_HANDLE context;

/* WebGL 2, or 1 where that is all there is. The canvas keeps one context for its whole life. */
static qboolean CreateContext( int width, int height ) {
	EmscriptenWebGLContextAttributes attributes;

	Web_UseCanvas();
	emscripten_set_canvas_element_size( "#canvas", width, height );
	if ( !context ) {
		emscripten_webgl_init_context_attributes( &attributes );
		attributes.alpha = 0;
		attributes.depth = 1;
		attributes.stencil = 1;
		attributes.antialias = r_ati_fsaa_samples->integer > 1;
		attributes.powerPreference = EM_WEBGL_POWER_PREFERENCE_HIGH_PERFORMANCE;
		attributes.majorVersion = 2;
		context = emscripten_webgl_create_context( "#canvas", &attributes );
		if ( context <= 0 ) {
			attributes.majorVersion = 1;
			context = emscripten_webgl_create_context( "#canvas", &attributes );
		}
		if ( context <= 0 ) {
			context = 0;
			return qfalse;
		}
	}
	return emscripten_webgl_make_context_current( context ) == EMSCRIPTEN_RESULT_SUCCESS;
}

void GLimp_Init( void ) {
	if ( !R_GetModeInfo( &glConfig.vidWidth, &glConfig.vidHeight, &glConfig.windowAspect, r_mode->integer ) ) {
		glConfig.vidWidth = 640;
		glConfig.vidHeight = 480;
		glConfig.windowAspect = 4.0f / 3.0f;
	}
	if ( !CreateContext( glConfig.vidWidth, glConfig.vidHeight ) ) {
		ri.Error( ERR_VID_FATAL, "GLimp_Init() - this browser gives no WebGL context" );
	}
	WGL_Init();
	Web_HostVideoMode( glConfig.vidWidth, glConfig.vidHeight );

	Q_strncpyz( glConfig.vendor_string, (const char *)qglGetString( GL_VENDOR ), sizeof( glConfig.vendor_string ) );
	Q_strncpyz( glConfig.renderer_string, (const char *)qglGetString( GL_RENDERER ), sizeof( glConfig.renderer_string ) );
	Q_strncpyz( glConfig.version_string, (const char *)qglGetString( GL_VERSION ), sizeof( glConfig.version_string ) );
	Q_strncpyz( glConfig.extensions_string, (const char *)qglGetString( GL_EXTENSIONS ), sizeof( glConfig.extensions_string ) );

	glConfig.driverType = GLDRV_ICD;
	glConfig.hardwareType = GLHW_GENERIC;
	glConfig.colorBits = 32;
	glConfig.depthBits = 24;
	glConfig.stencilBits = 8;
	glConfig.isFullscreen = qfalse;
	glConfig.deviceSupportsGamma = qfalse;      // textures are brightened when they are loaded instead
	glConfig.textureCompression = TC_NONE;
	glConfig.textureEnvAddAvailable = qtrue;
	glConfig.maxActiveTextures = 2;
	glConfig.NVFogAvailable = qfalse;           // fog is always per pixel, see web_gl.c
	glConfig.anisotropicAvailable = r_ext_texture_filter_anisotropic->integer
									&& emscripten_webgl_enable_extension( context, "EXT_texture_filter_anisotropic" );

	qglActiveTextureARB = WGL_ActiveTexture;
	qglClientActiveTextureARB = WGL_ClientActiveTexture;
	qglMultiTexCoord2fARB = WGL_MultiTexCoord2f;
	qglLockArraysEXT = WGL_LockArrays;
	qglUnlockArraysEXT = WGL_UnlockArrays;
}

void GLimp_Shutdown( void ) {
	WGL_Shutdown();
	// an empty glConfig is how the renderer knows that it has to call GLimp_Init again
	memset( &glConfig, 0, sizeof( glConfig ) );
	memset( &glState, 0, sizeof( glState ) );
}

/* The browser shows the canvas when the frame callback ends. */
void GLimp_EndFrame( void ) {
	const webGLStats_t *stats;

	WGL_EndFrame();
	stats = WGL_Stats();
	Web_HostFrame( stats->draws, stats->triangles, stats->vertexBytes );
}

void GLimp_LogComment( char *comment ) {
}

void GLimp_SetGamma( unsigned char red[256], unsigned char green[256], unsigned char blue[256] ) {
}

/* No second processor for the back end. */
qboolean GLimp_SpawnRenderThread( void ( *function )( void ) ) {
	return qfalse;
}

void *GLimp_RendererSleep( void ) {
	return NULL;
}

void GLimp_FrontEndSleep( void ) {
}

void GLimp_WakeRenderer( void *data ) {
}
