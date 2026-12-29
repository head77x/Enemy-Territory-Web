# Builds the original C engine in ../../src for the browser with Emscripten.
#
#   make -j                 the release build: build/release/{engine.mjs,engine.wasm,*.mp.wasm32.so}
#   make -j BUILD=debug     with assertions and names
#
# Needs the Emscripten version in emscripten-version.txt (emcc on the PATH). File lists follow src/SConscript.*.

SRC   := ../../src
BUILD ?= release
OUT   := build/$(BUILD)
OBJ   := $(OUT)/obj

ifeq ($(BUILD),debug)
  OPT := -O1 -g2 -D_DEBUG
  LINK_OPT := -O1 -g2 -sASSERTIONS=1 -sSTACK_OVERFLOW_CHECK=1
else
  OPT := -O3 -DNDEBUG
  LINK_OPT := -O3
endif

# WebAssembly checks every call through a pointer against the function's real type and stops when they differ.
CALLS := -Werror=cast-function-type-mismatch -Werror=incompatible-function-pointer-types

# The code is C from before C99: old inline rules, aliasing through casts, wrapping integers.
CFLAGS := -std=gnu89 -fno-strict-aliasing -fwrapv -fno-builtin-strlwr -sSUPPORT_LONGJMP=wasm $(OPT) \
  -Wno-everything -Werror=implicit-function-declaration $(CALLS)
CXXFLAGS := -std=gnu++98 -fno-strict-aliasing -fwrapv -fno-exceptions -fno-rtti $(OPT) -Wno-everything

JPEG := $(addprefix jpeg-6/,jcapimin.c jchuff.c jcinit.c jccoefct.c jccolor.c jfdctflt.c jcdctmgr.c jcphuff.c \
  jcmainct.c jcmarker.c jcmaster.c jcomapi.c jcparam.c jcprepct.c jcsample.c jdapimin.c jdapistd.c jdatasrc.c \
  jdcoefct.c jdcolor.c jddctmgr.c jdhuff.c jdinput.c jdmainct.c jdmarker.c jdmaster.c jdpostct.c jdsample.c \
  jdtrans.c jerror.c jidctflt.c jmemmgr.c jmemnobs.c jutils.c)

RENDERER := $(addprefix renderer/,tr_animation_mdm.c tr_animation_mds.c tr_backend.c tr_bsp.c tr_cmds.c tr_cmesh.c \
  tr_curve.c tr_decals.c tr_flares.c tr_font.c tr_image.c tr_init.c tr_light.c tr_main.c tr_marks.c tr_mesh.c \
  tr_model.c tr_noise.c tr_scene.c tr_shade.c tr_shade_calc.c tr_shader.c tr_shadows.c tr_sky.c tr_surface.c tr_world.c)

SERVER := $(addprefix server/,sv_bot.c sv_ccmds.c sv_client.c sv_game.c sv_init.c sv_main.c sv_net_chan.c \
  sv_snapshot.c sv_world.c)

QCOMMON := $(addprefix qcommon/,cm_load.c cm_patch.c cm_polylib.c cm_test.c cm_trace.c cmd.c common.c cvar.c files.c \
  huffman.c md4.c msg.c net_chan.c unzip.c vm.c vm_interpreted.c dl_main_stubs.c)

SPLINES := $(addprefix splines/,math_angles.cpp math_matrix.cpp math_quaternion.cpp math_vector.cpp q_parse.cpp \
  q_shared.c splines.cpp util_str.cpp)

CLIENT := $(addprefix client/,cl_cgame.c cl_cin.c cl_console.c cl_input.c cl_keys.c cl_main.c cl_net_chan.c cl_parse.c \
  cl_scrn.c cl_ui.c snd_adpcm.c snd_dma.c snd_mem.c snd_mix.c snd_wavelet.c)

BOTLIB := $(filter-out botlib/botlib_stub.c,$(addprefix botlib/,$(notdir $(wildcard $(SRC)/botlib/*.c))))

PLATFORM := unix/unix_shared.c $(addprefix web/,web_gl.c web_glimp.c web_input.c web_main.c web_module.c web_net.c web_snd.c)

BOTAI := $(addprefix botai/,ai_cmd.c ai_dmgoal_mp.c ai_dmnet_mp.c ai_dmq3.c ai_main.c ai_script.c ai_script_actions.c ai_team.c)

QAGAME := $(BOTAI) $(addprefix game/,bg_animation.c bg_animgroup.c bg_campaign.c bg_character.c bg_classes.c bg_misc.c \
  bg_pmove.c bg_slidemove.c bg_sscript.c bg_stats.c bg_tracemap.c g_active.c g_alarm.c g_antilag.c g_bot.c \
  g_buddy_list.c g_character.c g_client.c g_cmds.c g_cmds_ext.c g_combat.c g_config.c g_fireteams.c g_items.c g_main.c \
  g_match.c g_mem.c g_misc.c g_missile.c g_mover.c g_multiview.c g_props.c g_referee.c g_save.c g_script.c \
  g_script_actions.c g_session.c g_spawn.c g_stats.c g_sv_entities.c g_svcmds.c g_syscalls.c g_systemmsg.c g_target.c \
  g_team.c g_teammapdata.c g_trigger.c g_utils.c g_vote.c g_weapon.c q_math.c q_shared.c)

CGAME := $(addprefix cgame/,cg_atmospheric.c cg_character.c cg_commandmap.c cg_consolecmds.c cg_debriefing.c cg_draw.c \
  cg_drawtools.c cg_effects.c cg_ents.c cg_event.c cg_fireteamoverlay.c cg_fireteams.c cg_flamethrower.c cg_info.c \
  cg_limbopanel.c cg_loadpanel.c cg_localents.c cg_main.c cg_marks.c cg_missionbriefing.c cg_multiview.c cg_newDraw.c \
  cg_particles.c cg_players.c cg_playerstate.c cg_polybus.c cg_popupmessages.c cg_predict.c cg_scoreboard.c \
  cg_servercmds.c cg_snapshot.c cg_sound.c cg_spawn.c cg_statsranksmedals.c cg_syscalls.c cg_trails.c cg_view.c \
  cg_weapons.c cg_window.c) \
  $(addprefix game/,bg_animation.c bg_animgroup.c bg_character.c bg_classes.c bg_misc.c bg_pmove.c bg_slidemove.c \
  bg_sscript.c bg_stats.c bg_tracemap.c q_math.c q_shared.c) ui/ui_shared.c

UI := $(addprefix ui/,ui_atoms.c ui_gameinfo.c ui_loadpanel.c ui_main.c ui_players.c ui_shared.c ui_syscalls.c ui_util.c) \
  $(addprefix game/,bg_campaign.c bg_classes.c bg_misc.c q_math.c q_shared.c)

# game/q_math.c and q_shared.c are part of the engine as well as of every module.
ENGINE := $(JPEG) $(RENDERER) $(SERVER) $(QCOMMON) $(CLIENT) $(PLATFORM) game/q_math.c game/q_shared.c

objects = $(patsubst %,$(OBJ)/$(1)/%.o,$(2))
ENGINE_O := $(call objects,engine,$(ENGINE))
SPLINES_O := $(call objects,engine,$(SPLINES))
BOTLIB_O := $(call objects,botlib,$(BOTLIB))
QAGAME_O := $(call objects,qagame,$(QAGAME))
CGAME_O  := $(call objects,cgame,$(CGAME))
UI_O     := $(call objects,ui,$(UI))

MODULES := $(OUT)/qagame.mp.wasm32.so $(OUT)/cgame.mp.wasm32.so $(OUT)/ui.mp.wasm32.so

all: $(OUT)/engine.mjs $(MODULES)

# Position independent code everywhere: the modules are loaded at run time beside the engine. The modules hide
# their names, because cgame, ui and qagame each have their own copy of hundreds of equally named functions.
$(ENGINE_O) $(SPLINES_O) $(BOTLIB_O): PART := -fPIC
$(BOTLIB_O): PART += -DBOTLIB
$(QAGAME_O): PART := -fPIC -fvisibility=hidden -DGAMEDLL
$(CGAME_O): PART := -fPIC -fvisibility=hidden -DCGAMEDLL
$(UI_O): PART := -fPIC -fvisibility=hidden -DUIDLL

define compile
$(OBJ)/$(1)/%.c.o: $(SRC)/%.c Makefile
	@mkdir -p $$(@D)
	@emcc $$(CFLAGS) $$(PART) -MMD -MP -c $$< -o $$@
$(OBJ)/$(1)/%.cpp.o: $(SRC)/%.cpp Makefile
	@mkdir -p $$(@D)
	@em++ $$(CXXFLAGS) $$(PART) -MMD -MP -c $$< -o $$@
endef
$(foreach part,engine botlib qagame cgame ui,$(eval $(call compile,$(part))))

$(OUT)/qagame.mp.wasm32.so: $(QAGAME_O)
$(OUT)/cgame.mp.wasm32.so: $(CGAME_O)
$(OUT)/ui.mp.wasm32.so: $(UI_O)
$(MODULES):
	@echo link $@; emcc $(LINK_OPT) -sSIDE_MODULE=2 -sEXPORTED_FUNCTIONS=_vmMain,_dllEntry -sSUPPORT_LONGJMP=wasm $^ -o $@

# A library, as in the original build: its q_shared.c also holds functions the engine has elsewhere.
$(OUT)/splines.a: $(SPLINES_O)
	@emar rcs $@ $^

# MAIN_MODULE=2 keeps only what is used, so the modules are named here: the linker then keeps what they import.
$(OUT)/engine.mjs: $(ENGINE_O) $(BOTLIB_O) $(OUT)/splines.a $(MODULES)
	@echo link $@; em++ $(LINK_OPT) $^ -o $@ \
	  -sMAIN_MODULE=2 -sAUTOLOAD_DYLIBS=0 -sSUPPORT_LONGJMP=wasm \
	  -sMODULARIZE=1 -sEXPORT_ES6=1 -sEXPORT_NAME=createEngine -sENVIRONMENT=web,worker,node \
	  -sMAX_WEBGL_VERSION=2 -sGL_ENABLE_GET_PROC_ADDRESS=0 -sDYNAMIC_EXECUTION=0 \
	  -sINITIAL_MEMORY=268435456 -sALLOW_MEMORY_GROWTH=1 -sMAXIMUM_MEMORY=2147483648 -sSTACK_SIZE=4194304 \
	  -sEXPORTED_FUNCTIONS=_main,_free -sFORCE_FILESYSTEM=1 -sEXIT_RUNTIME=0 -sINVOKE_RUN=0 \
	  -sEXPORTED_RUNTIME_METHODS=FS,callMain,HEAPU8,HEAP16,stringToNewUTF8

clean:
	rm -rf build

-include $(shell find $(OBJ) -name '*.d' 2>/dev/null)
.PHONY: all clean
