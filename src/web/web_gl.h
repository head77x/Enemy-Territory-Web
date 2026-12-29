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
 * web_gl.h
 *
 * The renderer calls OpenGL 1.x through the qgl* names. WebGL has no fixed function pipeline, so for the
 * browser every qgl* name the renderer uses is mapped to a WGL_* function of web_gl.c, which offers that
 * subset on top of WebGL. A qgl* name missing here is an error at link time, never a silent no-op.
 */

#ifndef WEB_GL_H
#define WEB_GL_H

#ifdef __cplusplus
extern "C" {
#endif

/* Numbers for the last finished frame, for the page and the tests. */
typedef struct {
	int draws;
	int triangles;
	int stateChanges;
	int vertexBytes;
	int flushes;
} webGLStats_t;

/* Life cycle, called by web_glimp.c. */
void    WGL_Init( void );
void    WGL_Shutdown( void );
void    WGL_EndFrame( void );
const webGLStats_t *WGL_Stats( void );

/* The OpenGL 1.x subset. */
void    WGL_AlphaFunc( GLenum func, GLclampf ref );
void    WGL_Begin( GLenum mode );
void    WGL_BindTexture( GLenum target, GLuint texture );
void    WGL_BlendFunc( GLenum sfactor, GLenum dfactor );
void    WGL_Clear( GLbitfield mask );
void    WGL_ClearColor( GLclampf r, GLclampf g, GLclampf b, GLclampf a );
void    WGL_ClearDepth( double depth );
void    WGL_ClearStencil( GLint s );
void    WGL_ClipPlane( GLenum plane, const double *equation );
void    WGL_Color3f( float r, float g, float b );
void    WGL_Color3fv( const float *c );
void    WGL_Color4f( float r, float g, float b, float a );
void    WGL_Color4fv( const float *c );
void    WGL_Color4ubv( const GLubyte *c );
void    WGL_ColorMask( GLboolean r, GLboolean g, GLboolean b, GLboolean a );
void    WGL_ColorPointer( GLint size, GLenum type, GLsizei stride, const void *p );
void    WGL_CopyTexImage2D( GLenum target, GLint level, GLenum format, GLint x, GLint y, GLsizei w, GLsizei h, GLint border );
void    WGL_CullFace( GLenum mode );
void    WGL_DeleteTextures( GLsizei n, const GLuint *textures );
void    WGL_DepthFunc( GLenum func );
void    WGL_DepthMask( GLboolean flag );
void    WGL_DepthRange( double n, double f );
void    WGL_Disable( GLenum cap );
void    WGL_DisableClientState( GLenum array );
void    WGL_DrawBuffer( GLenum buffer );
void    WGL_DrawElements( GLenum mode, GLsizei count, GLenum type, const void *indices );
void    WGL_Enable( GLenum cap );
void    WGL_EnableClientState( GLenum array );
void    WGL_End( void );
void    WGL_Finish( void );
void    WGL_Fogf( GLenum pname, float v );
void    WGL_Fogfv( GLenum pname, const float *v );
void    WGL_Fogi( GLenum pname, GLint v );
void    WGL_GenTextures( GLsizei n, GLuint *textures );
GLenum  WGL_GetError( void );
void    WGL_GetFloatv( GLenum pname, GLfloat *v );
void    WGL_GetIntegerv( GLenum pname, GLint *v );
const GLubyte *WGL_GetString( GLenum name );
void    WGL_Hint( GLenum target, GLenum mode );
void    WGL_LineWidth( float w );
void    WGL_LoadIdentity( void );
void    WGL_LoadMatrixf( const float *m );
void    WGL_MatrixMode( GLenum mode );
void    WGL_Ortho( double l, double r, double b, double t, double n, double f );
void    WGL_PointSize( float s );
void    WGL_PolygonMode( GLenum face, GLenum mode );
void    WGL_PolygonOffset( float factor, float units );
void    WGL_PopMatrix( void );
void    WGL_PushMatrix( void );
void    WGL_ReadPixels( GLint x, GLint y, GLsizei w, GLsizei h, GLenum format, GLenum type, void *pixels );
void    WGL_Scissor( GLint x, GLint y, GLsizei w, GLsizei h );
void    WGL_ShadeModel( GLenum mode );
void    WGL_StencilFunc( GLenum func, GLint ref, GLuint mask );
void    WGL_StencilMask( GLuint mask );
void    WGL_StencilOp( GLenum fail, GLenum zfail, GLenum zpass );
void    WGL_TexCoord2f( float s, float t );
void    WGL_TexCoord2fv( const float *v );
void    WGL_TexCoordPointer( GLint size, GLenum type, GLsizei stride, const void *p );
void    WGL_TexEnvf( GLenum target, GLenum pname, float v );
void    WGL_TexImage2D( GLenum target, GLint level, GLint internalFormat, GLsizei w, GLsizei h, GLint border, GLenum format, GLenum type, const void *pixels );
void    WGL_TexParameterf( GLenum target, GLenum pname, float v );
void    WGL_TexParameterfv( GLenum target, GLenum pname, const float *v );
void    WGL_TexParameteri( GLenum target, GLenum pname, GLint v );
void    WGL_TexSubImage2D( GLenum target, GLint level, GLint x, GLint y, GLsizei w, GLsizei h, GLenum format, GLenum type, const void *pixels );
void    WGL_Translatef( float x, float y, float z );
void    WGL_Vertex2f( float x, float y );
void    WGL_Vertex3f( float x, float y, float z );
void    WGL_Vertex3fv( const float *v );
void    WGL_VertexPointer( GLint size, GLenum type, GLsizei stride, const void *p );
void    WGL_Viewport( GLint x, GLint y, GLsizei w, GLsizei h );

/* The ARB/EXT entry points the renderer reaches through function pointers. */
void    WGL_ActiveTexture( GLenum texture );
void    WGL_ClientActiveTexture( GLenum texture );
void    WGL_MultiTexCoord2f( GLenum texture, float s, float t );
void    WGL_LockArrays( GLint first, GLint count );
void    WGL_UnlockArrays( void );

/* Debug text drawing with display lists, and glArrayElement: not available in the browser. */
void    WGL_CallList( GLuint list );
void    WGL_CallLists( GLsizei n, GLenum type, const void *lists );
void    WGL_ListBase( GLuint base );
void    WGL_PushAttrib( GLbitfield mask );
void    WGL_PopAttrib( void );
void    WGL_RasterPos3fv( const float *v );
void    WGL_ArrayElement( GLint i );

#ifdef __cplusplus
}
#endif

#define qglAlphaFunc WGL_AlphaFunc
#define qglArrayElement WGL_ArrayElement
#define qglBegin WGL_Begin
#define qglBindTexture WGL_BindTexture
#define qglBlendFunc WGL_BlendFunc
#define qglCallList WGL_CallList
#define qglCallLists WGL_CallLists
#define qglClear WGL_Clear
#define qglClearColor WGL_ClearColor
#define qglClearDepth WGL_ClearDepth
#define qglClearStencil WGL_ClearStencil
#define qglClipPlane WGL_ClipPlane
#define qglColor3f WGL_Color3f
#define qglColor3fv WGL_Color3fv
#define qglColor4f WGL_Color4f
#define qglColor4fv WGL_Color4fv
#define qglColor4ubv WGL_Color4ubv
#define qglColorMask WGL_ColorMask
#define qglColorPointer WGL_ColorPointer
#define qglCopyTexImage2D WGL_CopyTexImage2D
#define qglCullFace WGL_CullFace
#define qglDeleteTextures WGL_DeleteTextures
#define qglDepthFunc WGL_DepthFunc
#define qglDepthMask WGL_DepthMask
#define qglDepthRange WGL_DepthRange
#define qglDisable WGL_Disable
#define qglDisableClientState WGL_DisableClientState
#define qglDrawBuffer WGL_DrawBuffer
#define qglDrawElements WGL_DrawElements
#define qglEnable WGL_Enable
#define qglEnableClientState WGL_EnableClientState
#define qglEnd WGL_End
#define qglFinish WGL_Finish
#define qglFogf WGL_Fogf
#define qglFogfv WGL_Fogfv
#define qglFogi WGL_Fogi
#define qglGenTextures WGL_GenTextures
#define qglGetError WGL_GetError
#define qglGetFloatv WGL_GetFloatv
#define qglGetIntegerv WGL_GetIntegerv
#define qglGetString WGL_GetString
#define qglHint WGL_Hint
#define qglLineWidth WGL_LineWidth
#define qglListBase WGL_ListBase
#define qglLoadIdentity WGL_LoadIdentity
#define qglLoadMatrixf WGL_LoadMatrixf
#define qglMatrixMode WGL_MatrixMode
#define qglOrtho WGL_Ortho
#define qglPointSize WGL_PointSize
#define qglPolygonMode WGL_PolygonMode
#define qglPolygonOffset WGL_PolygonOffset
#define qglPopAttrib WGL_PopAttrib
#define qglPopMatrix WGL_PopMatrix
#define qglPushAttrib WGL_PushAttrib
#define qglPushMatrix WGL_PushMatrix
#define qglRasterPos3fv WGL_RasterPos3fv
#define qglReadPixels WGL_ReadPixels
#define qglScissor WGL_Scissor
#define qglShadeModel WGL_ShadeModel
#define qglStencilFunc WGL_StencilFunc
#define qglStencilMask WGL_StencilMask
#define qglStencilOp WGL_StencilOp
#define qglTexCoord2f WGL_TexCoord2f
#define qglTexCoord2fv WGL_TexCoord2fv
#define qglTexCoordPointer WGL_TexCoordPointer
#define qglTexEnvf WGL_TexEnvf
#define qglTexImage2D WGL_TexImage2D
#define qglTexParameterf WGL_TexParameterf
#define qglTexParameterfv WGL_TexParameterfv
#define qglTexParameteri WGL_TexParameteri
#define qglTexSubImage2D WGL_TexSubImage2D
#define qglTranslatef WGL_Translatef
#define qglVertex2f WGL_Vertex2f
#define qglVertex3f WGL_Vertex3f
#define qglVertex3fv WGL_Vertex3fv
#define qglVertexPointer WGL_VertexPointer
#define qglViewport WGL_Viewport

#endif /* WEB_GL_H */
